"""重要な速報のメール(詳細設計 3.16。K-093)。

- feed の保存(3.6)と訳(3.13)の後に、この回で新しく入った行と、この回で exploited が立った行だけを見る
- 条件(3.16.2):vuln は KEV か cvss が cvss_min 以上、outage は復旧済みでなく outage_words のどれかを含む
- 本文はテキストだけ。元の記事の URL は載せず、NODAL の中の URL だけを載せる。1回の起動で多くて1通
- 送り先は Resend の HTTP API の1か所だけ(TLS は標準の検証。転送は辿らない)。送り直しはしない
- キー・宛先・送り元は環境変数(netacho-sync の Secrets)だけから読み、ログと要約には出さない
- 送れなくても feed の終了コードは変えない(取得と保存は済んでいる)
"""

from __future__ import annotations

import http.client
import json
import re
import ssl
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Callable, Mapping, Protocol

from .feedconfig import NotifyRule
from .report import NotifySummary

HOST = "api.resend.com"
PATH = "/emails"
TIMEOUT_SECONDS = 10.0
APP_URL = "https://nodal-22g.pages.dev/"
MAX_LISTED = 10  # 本文に並べる件数。残りは「ほか N 件」
MAX_TITLE = 200  # 1件の題の字数
KEV_MARK = "悪用あり(KEV)"
RESOLVED = "復旧済み"  # feedparse.STATUS_WORDS の resolved
ENV_KEY = "RESEND_NOTIFY_KEY"
ENV_TO = "NOTIFY_TO"
ENV_FROM = "NOTIFY_FROM"


@dataclass(frozen=True)
class NotifyCreds:
    key: str
    to: str
    sender: str


class _Row(Protocol):
    id: str
    kind: str
    title: str
    title_ja: str | None
    translate_status: str
    cvss: Any
    exploited: bool
    status: str | None
    summary: str | None


def read_credentials(env: Mapping[str, str]) -> NotifyCreds | None:
    """3つとも値があるときだけ返す。どれかが無い・空なら None(送らない)。値は持つだけで、どこにも出さない。"""
    key = (env.get(ENV_KEY) or "").strip()
    to = (env.get(ENV_TO) or "").strip()
    sender = (env.get(ENV_FROM) or "").strip()
    if not key or not to or not sender:
        return None
    return NotifyCreds(key=key, to=to, sender=sender)


def _cvss(value: Any) -> Decimal | None:
    if value is None:
        return None
    try:
        return Decimal(str(value))
    except Exception:
        return None


def matches(row: _Row, rule: NotifyRule) -> bool:
    """送る条件に当たるか(詳細設計 3.16.2)。"""
    if row.kind == "vuln":
        cvss = _cvss(row.cvss)
        return bool(row.exploited) or (cvss is not None and cvss >= rule.cvss_min)
    if row.kind == "outage":
        if (row.status or "") == RESOLVED:
            return False
        text = f"{row.title or ''}\n{row.summary or ''}".casefold()
        return any(w in text for w in rule.outage_words)
    return False


URL_RE = re.compile(r"(?:https?|ftp)://\S+|www\.\S+", re.IGNORECASE)


def _one_line(text: str) -> str:
    """改行・制御文字を空白にし、題の中の URL を伏せ(メールのソフトがリンクにしないように)、空白をまとめ、MAX_TITLE 字で切る。"""
    text = URL_RE.sub("(URL 省略)", text)
    cleaned = "".join(" " if (ord(c) < 32 or 0x7F <= ord(c) < 0xA0 or c in "  ") else c for c in text)
    cleaned = " ".join(cleaned.split())
    return cleaned if len(cleaned) <= MAX_TITLE else cleaned[:MAX_TITLE - 1] + "…"


def _title(row: _Row) -> str:
    if row.translate_status == "done" and row.title_ja and row.title_ja.strip():
        return _one_line(row.title_ja)
    return _one_line(row.title or "(見出しなし)")


def _app_link(row: _Row) -> str:
    """NODAL の中の詳細の URL(元の記事の URL は使わない)。id は 32 桁の 16 進だけを通す。"""
    if row.kind == "vuln" and len(row.id) == 32 and all(c in "0123456789abcdef" for c in row.id):
        return f"{APP_URL}#/vuln/{row.id}"
    return f"{APP_URL}#/feed?kind={row.kind}" if row.kind == "outage" else APP_URL


def compose(rows: list[_Row], test: bool = False) -> tuple[str, str]:
    """(件名, 本文)。件名には題を入れない。本文は1件につき2行(種類と題/NODAL の URL)。test は試し送り。"""
    subject = f"NODAL 速報 {len(rows)} 件"
    lines = ["新しい重要な速報があります。", ""]
    if test:
        subject = f"【試験】{subject}"
        lines = ["これは試し送り(notify-test)です。下の2件は架空のもので、本物の速報ではありません。", ""]
    for row in rows[:MAX_LISTED]:
        if row.kind == "vuln":
            marks = []
            cvss = _cvss(row.cvss)
            if cvss is not None:
                marks.append(f"CVSS {cvss}")
            if row.exploited:
                marks.append(KEV_MARK)
            head = "【脆弱性" + ("・" + "・".join(marks) if marks else "") + "】"
        else:
            head = "【障害】"
        lines.append(f"{head}{_title(row)}")
        lines.append(f"  {_app_link(row)}")
    if len(rows) > MAX_LISTED:
        lines.append(f"ほか {len(rows) - MAX_LISTED} 件")
    lines += ["", "このメールは NODAL の公式フィードの取得から自動で送っています。"]
    return subject, "\n".join(lines) + "\n"


class _Conn(Protocol):
    def request(self, method: str, url: str, body: bytes, headers: Mapping[str, str]) -> None: ...

    def getresponse(self) -> Any: ...

    def close(self) -> None: ...


def _connect(timeout: float) -> _Conn:
    return http.client.HTTPSConnection(HOST, 443, timeout=timeout, context=ssl.create_default_context())


class ResendSender:
    """POST を1回送り、HTTP の状態を返す(本文は読まない)。connect を差し替えると、試験でネットワークに出ない。"""

    def __init__(self, connect: Callable[[float], _Conn] = _connect, seconds: float = TIMEOUT_SECONDS) -> None:
        self._connect = connect
        self._seconds = seconds

    def __call__(self, body: bytes, headers: Mapping[str, str]) -> int:
        conn = self._connect(self._seconds)
        try:
            conn.request("POST", PATH, body, dict(headers))
            return int(conn.getresponse().status)
        finally:
            conn.close()


def send(creds: NotifyCreds, subject: str, text: str, sender: Callable[[bytes, Mapping[str, str]], int]) -> int:
    body = json.dumps({"from": creds.sender, "to": [creds.to], "subject": subject, "text": text},
                      ensure_ascii=False).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {creds.key}",
        "Content-Type": "application/json",
        "User-Agent": "nodal-feed",
    }
    return sender(body, headers)


@dataclass
class _SampleRow:
    id: str
    kind: str
    title: str
    title_ja: str | None
    translate_status: str
    cvss: Any
    exploited: bool
    status: str | None
    summary: str | None


# 試し送りの架空の2件(notify-test。詳細設計 3.16.6)。本物の行ではない
SAMPLE_RULE = NotifyRule(cvss_min=Decimal("9.0"), outage_words=("major outage",))


def sample_rows() -> list[_Row]:
    return [
        _SampleRow(id="0" * 32, kind="vuln", title="Fictional test vulnerability", title_ja="架空の試験用の脆弱性",
                   translate_status="done", cvss=Decimal("9.8"), exploited=True, status=None, summary=None),
        _SampleRow(id="1" * 32, kind="outage", title="Fictional major outage (test)", title_ja="架空の大規模障害(試験)",
                   translate_status="done", cvss=None, exploited=False, status="調査中", summary="Major outage"),
    ]


def run(rows: list[_Row], rule: NotifyRule, creds: NotifyCreds,
        sender: Callable[[bytes, Mapping[str, str]], int], ns: NotifySummary, test: bool = False) -> None:
    """条件に当たる行があれば1通送る。結果は ns に件数と状態だけを書く(例外は外に出さない)。"""
    hits = [r for r in rows if matches(r, rule)]
    ns.candidates = len(rows)
    ns.matched = len(hits)
    if not hits:
        ns.state = "none"
        return
    subject, text = compose(hits, test)
    try:
        status = send(creds, subject, text, sender)
    except Exception:
        ns.state = "failed"
        ns.stop = "E-NOTIFY"
        return
    if 200 <= status < 300:
        ns.state = "sent"
    else:
        ns.state = "failed"
        ns.stop = f"E-NOTIFY(HTTP {status})"
