"""重要な速報のメールの試験。TST-NTF-01〜04(詳細設計 3.16)。

送信は FakeSender に差し替え、ネットワークに出ない。値はすべて架空(宛先・キーも架空の文字列)。
DB を使う試験は test_feed_db の土台を使う(NODAL_TEST_ADMIN_URL が無ければ skip)。
"""

from __future__ import annotations

import io
import json
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any, Mapping

import pytest

import nodal_sync.__main__ as cli
from nodal_sync import notify
from nodal_sync.feedconfig import FeedConfigError, NotifyRule, parse_feed_config
from nodal_sync.feedparse import SourceOutcome
from nodal_sync.report import NotifySummary
from test_feed_db import entry, fake_expat, feed_conn, feed_db, source, write  # noqa: F401(fixture を使う)
from test_feed_main import NOW, SOURCES, FakeFeedFetcher, ok_results, write_feed_config

RULE = NotifyRule(cvss_min=Decimal("9.0"), outage_words=("major outage",))
FAKE_KEY = "fake-notify-key-0000"  # 架空の鍵
ENV = {"RESEND_NOTIFY_KEY": FAKE_KEY, "NOTIFY_TO": "owner@example.invalid", "NOTIFY_FROM": "nodal@example.invalid"}
HEX = "0123456789abcdef0123456789abcdef"


@dataclass
class Row:
    id: str = HEX
    kind: str = "vuln"
    title: str = "Fictional vulnerability"
    title_ja: str | None = None
    translate_status: str = "pending"
    cvss: Any = None
    exploited: bool = False
    status: str | None = None
    summary: str | None = None


class FakeSender:
    def __init__(self, status: int = 200, error: Exception | None = None) -> None:
        self.status = status
        self.error = error
        self.calls: list[tuple[bytes, Mapping[str, str]]] = []

    def __call__(self, body: bytes, headers: Mapping[str, str]) -> int:
        self.calls.append((body, headers))
        if self.error is not None:
            raise self.error
        return self.status


# ---------------------------------------------------------------
# TST-NTF-01 条件
def test_tst_ntf_01_vuln_conditions() -> None:
    assert notify.matches(Row(exploited=True), RULE)
    assert notify.matches(Row(cvss=Decimal("9.0")), RULE)
    assert notify.matches(Row(cvss=Decimal("9.8")), RULE)
    assert not notify.matches(Row(cvss=Decimal("8.9")), RULE)
    assert not notify.matches(Row(cvss=None), RULE)


def test_tst_ntf_01_outage_and_other_kinds() -> None:
    assert notify.matches(Row(kind="outage", summary="Investigating - Major Outage of API"), RULE)
    assert notify.matches(Row(kind="outage", title="MAJOR OUTAGE in region"), RULE)
    assert not notify.matches(Row(kind="outage", summary="Major outage", status="復旧済み"), RULE)
    assert not notify.matches(Row(kind="outage", summary="Elevated error rates"), RULE)
    assert not notify.matches(Row(kind="release", cvss=Decimal("10.0"), exploited=True), RULE)


def test_tst_ntf_01_config_notify() -> None:
    base = {"watch_products": ["ExampleGuard"], "sources": [dict(SOURCES["example-kev"])]}
    cfg = parse_feed_config({**base, "notify": {"cvss_min": 9.0, "outage_words": ["Major Outage "]}})
    assert cfg.notify == NotifyRule(cvss_min=Decimal("9.0"), outage_words=("major outage",))
    assert parse_feed_config(base).notify is None
    for bad in ({"cvss_min": 11, "outage_words": ["major outage"]}, {"cvss_min": 9.0, "outage_words": []},
                {"cvss_min": 9.0, "outage_words": ["ab"]}, {"cvss_min": 9.0}, {"cvss_min": "9", "outage_words": ["x"]},
                {"cvss_min": 9.0, "outage_words": ["major outage"], "extra": 1}):
        with pytest.raises(FeedConfigError) as e:
            parse_feed_config({**base, "notify": bad})
        assert e.value.code == "E-FEED-CONFIG-NOTIFY"


# ---------------------------------------------------------------
# TST-NTF-03 本文
def test_tst_ntf_03_text_only_without_source_url() -> None:
    rows = [Row(title="Fictional <script>alert(1)</script>\nsecond line", cvss=Decimal("9.8"), exploited=True,
                summary="https://evil.example.com/ should not appear"),
            Row(id="x" * 32, kind="outage", title="Major outage", title_ja="架空の大規模障害", translate_status="done")]
    subject, text = notify.compose(rows)
    assert subject == "NODAL 速報 2 件"
    assert "<script>alert(1)</script> second line" in text  # 文字のまま。改行は空白に
    assert "【脆弱性・CVSS 9.8・悪用あり(KEV)】" in text
    assert f"https://nodal-22g.pages.dev/#/vuln/{HEX}" in text
    assert "【障害】架空の大規模障害" in text
    assert "https://nodal-22g.pages.dev/#/feed?kind=outage" in text
    assert "evil.example.com" not in text
    assert "#/vuln/xxxx" not in text


def test_tst_ntf_03_lists_ten_and_counts_the_rest() -> None:
    rows = [Row(title=f"Fictional {i}", cvss=Decimal("9.1")) for i in range(13)]
    _, text = notify.compose(rows)
    assert "Fictional 9" in text and "Fictional 10" not in text
    assert "ほか 3 件" in text
    _, long_text = notify.compose([Row(title="a" * 500)])
    assert ("a" * 199 + "…") in long_text and "a" * 200 not in long_text


def test_tst_ntf_03_request_body_and_headers() -> None:
    sender = FakeSender()
    creds = notify.read_credentials(ENV)
    assert creds is not None
    ns = NotifySummary()
    notify.run([Row(cvss=Decimal("9.8"))], RULE, creds, sender, ns)
    assert ns.state == "sent" and (ns.candidates, ns.matched) == (1, 1)
    body, headers = sender.calls[0]
    sent = json.loads(body)
    assert set(sent) == {"from", "to", "subject", "text"}  # html は送らない
    assert sent["to"] == ["owner@example.invalid"]
    assert headers["Authorization"] == f"Bearer {FAKE_KEY}"
    assert FAKE_KEY not in ns.render()


# ---------------------------------------------------------------
# TST-NTF-04 送らないとき・送れないとき
def test_tst_ntf_04_credentials_need_all_three() -> None:
    assert notify.read_credentials({}) is None
    for k in ENV:
        assert notify.read_credentials({**ENV, k: " "}) is None


def test_tst_ntf_04_failures_are_recorded_not_raised() -> None:
    creds = notify.read_credentials(ENV)
    assert creds is not None
    ns = NotifySummary()
    notify.run([Row(cvss=Decimal("9.8"))], RULE, creds, FakeSender(status=401), ns)
    assert (ns.state, ns.stop) == ("failed", "E-NOTIFY(HTTP 401)")
    ns = NotifySummary()
    notify.run([Row(cvss=Decimal("9.8"))], RULE, creds, FakeSender(error=TimeoutError()), ns)
    assert (ns.state, ns.stop) == ("failed", "E-NOTIFY")
    ns = NotifySummary()
    sender = FakeSender()
    notify.run([Row(cvss=Decimal("5.0"))], RULE, creds, sender, ns)
    assert ns.state == "none" and sender.calls == []


def test_tst_ntf_04_resend_sender_posts_once() -> None:
    class Conn:
        def __init__(self) -> None:
            self.requests: list[tuple[str, str]] = []
            self.closed = False

        def request(self, method: str, url: str, body: bytes, headers: Mapping[str, str]) -> None:
            self.requests.append((method, url))

        def getresponse(self) -> Any:
            return type("R", (), {"status": 200})()

        def close(self) -> None:
            self.closed = True

    conn = Conn()
    assert notify.ResendSender(connect=lambda s: conn)(b"{}", {}) == 200
    assert conn.requests == [("POST", "/emails")] and conn.closed


def test_tst_ntf_04_dry_run_and_no_config_do_not_send(tmp_path: Path, fake_expat: None) -> None:  # noqa: F811
    sender = FakeSender()
    out = io.StringIO()
    summary = tmp_path / "s.md"
    cfg = write_feed_config(tmp_path, notify={"cvss_min": 0.0, "outage_words": ["major outage"]})
    code = cli.main(["feed", "--config", cfg, "--dry-run"], env={**ENV, "GITHUB_STEP_SUMMARY": str(summary)},
                    out=out, feed_fetcher=FakeFeedFetcher(ok_results()), now=NOW, notify_send=sender)
    assert code == 0 and sender.calls == []
    assert "通知:dry-run のため送らない" in summary.read_text(encoding="utf-8")
    assert FAKE_KEY not in out.getvalue() + summary.read_text(encoding="utf-8")


# ---------------------------------------------------------------
# DB を使う試験
def test_tst_ntf_02_only_inserted_and_newly_exploited(feed_db: str, admin_sql: Any) -> None:  # noqa: F811
    """TST-NTF-02:新しく入った行と、この回で exploited が立った行だけが候補。既にあった行の更新は候補にしない。"""
    jvn, kev, cloud = source("example-jvn"), source("example-kev"), source("example-cloud")
    j = entry(jvn, "j1", cve_ids=["CVE-2026-91001"], severity="critical", cvss=Decimal("9.8"))
    c = entry(cloud, "c1")
    stats, _ = write(feed_db, [SourceOutcome(source=jvn, entries=[j]), SourceOutcome(source=cloud, entries=[c])])
    assert stats["example-jvn"].notify_ids == [j.id] and stats["example-cloud"].notify_ids == [c.id]
    # 2回目:同じ行は unchanged、題の変わった行は updated。どちらも候補にしない
    c2 = entry(cloud, "c1", title="Fictional changed title")
    stats, _ = write(feed_db, [SourceOutcome(source=jvn, entries=[j]), SourceOutcome(source=cloud, entries=[c2])])
    assert stats["example-jvn"].notify_ids == [] and stats["example-cloud"].notify_ids == []
    # KEV が後から来て exploited が立つ:まとめ先の行が候補。2回目は候補にしない
    k = entry(kev, "CVE-2026-91001", cve_ids=["CVE-2026-91001"], exploited=True)
    stats, _ = write(feed_db, [SourceOutcome(source=kev, entries=[k])])
    assert stats["example-kev"].notify_ids == [j.id]
    stats, _ = write(feed_db, [SourceOutcome(source=kev, entries=[k])])
    assert stats["example-kev"].notify_ids == []


def test_tst_ntf_04_feed_sends_once_and_failure_keeps_exit_code(feed_db: str, tmp_path: Path) -> None:  # noqa: F811
    """TST-NTF-04:当たる行があれば1通だけ送る。送れなくても終了コードは変わらず、キーはどこにも出ない。"""
    cfg = write_feed_config(tmp_path, notify={"cvss_min": 0.0, "outage_words": ["major outage"]})

    def run(sender: FakeSender, extra: list[str] | None = None) -> tuple[int, str]:
        out = io.StringIO()
        summary = tmp_path / "s.md"
        summary.write_text("", encoding="utf-8")
        env = {**ENV, "FEED_DB_URL": "postgresql://unused@localhost/unused", "GITHUB_STEP_SUMMARY": str(summary)}
        code = cli.main(["feed", "--config", cfg, "--no-translate", *(extra or [])], env=env, out=out,
                        feed_fetcher=FakeFeedFetcher(ok_results()), now=NOW,
                        feed_connect=lambda url, ca: feed_conn(feed_db), notify_send=sender)
        return code, out.getvalue() + summary.read_text(encoding="utf-8")

    failing = FakeSender(status=500)
    code, text = run(failing)
    assert code == 0 and len(failing.calls) == 1
    assert "E-NOTIFY(HTTP 500)" in text and FAKE_KEY not in text
    assert "owner@example.invalid" not in text
    # 2回目は新しい行が無いので送らない
    again = FakeSender()
    code, text = run(again)
    assert code == 0 and again.calls == []
    assert "送らない(当たる行なし)" in text or "候補 0" in text


def test_tst_ntf_04_no_notify_counts_without_sending(feed_db: str, tmp_path: Path) -> None:  # noqa: F811
    cfg = write_feed_config(tmp_path, notify={"cvss_min": 0.0, "outage_words": ["major outage"]})
    sender = FakeSender()
    out = io.StringIO()
    env = {**ENV, "FEED_DB_URL": "postgresql://unused@localhost/unused"}
    code = cli.main(["feed", "--config", cfg, "--no-translate", "--no-notify"], env=env, out=out,
                    feed_fetcher=FakeFeedFetcher(ok_results()), now=NOW,
                    feed_connect=lambda url, ca: feed_conn(feed_db), notify_send=sender)
    assert code == 0 and sender.calls == []
    assert "通知:--no-notify のため送らない(当たる行 " in out.getvalue()


def test_tst_ntf_03_urls_in_titles_are_masked() -> None:
    _, text = notify.compose([Row(title="See https://evil.example.com/x and www.evil.example.com now", cvss=Decimal("9.8"))])
    assert "evil.example.com" not in text
    assert "See (URL 省略) and (URL 省略) now" in text


def test_tst_ntf_04_unexpected_error_keeps_exit_code(feed_db: str, tmp_path: Path,  # noqa: F811
                                                     monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(rows: Any) -> Any:
        raise RuntimeError("secret-like detail")
    monkeypatch.setattr(notify, "compose", boom)
    cfg = write_feed_config(tmp_path, notify={"cvss_min": 0.0, "outage_words": ["major outage"]})
    out = io.StringIO()
    env = {**ENV, "FEED_DB_URL": "postgresql://unused@localhost/unused"}
    code = cli.main(["feed", "--config", cfg, "--no-translate"], env=env, out=out,
                    feed_fetcher=FakeFeedFetcher(ok_results()), now=NOW,
                    feed_connect=lambda url, ca: feed_conn(feed_db), notify_send=FakeSender())
    assert code == 0
    assert "E-NOTIFY" in out.getvalue() and "secret-like detail" not in out.getvalue()
    assert "## nodal-sync feed" in out.getvalue()


def test_tst_ntf_06_notify_test_sends_one_sample_without_db(tmp_path: Path) -> None:
    """TST-NTF-06:notify-test は DB に接続せず、架空の2件で【試験】の1通を送る。設定なしは 2、送れなければ 1。"""
    sender = FakeSender()
    out = io.StringIO()
    assert cli.main(["notify-test"], env=ENV, out=out, notify_send=sender,
                    feed_connect=lambda url, ca: (_ for _ in ()).throw(AssertionError("DB に接続した"))) == 0
    assert len(sender.calls) == 1
    sent = json.loads(sender.calls[0][0])
    assert sent["subject"] == "【試験】NODAL 速報 2 件"
    assert "試し送り" in sent["text"] and "架空の試験用の脆弱性" in sent["text"]
    assert FAKE_KEY not in out.getvalue() and "owner@example.invalid" not in out.getvalue()
    assert cli.main(["notify-test"], env={}, out=io.StringIO(), notify_send=sender) == 2
    assert cli.main(["notify-test"], env=ENV, out=io.StringIO(), notify_send=FakeSender(status=403)) == 1
