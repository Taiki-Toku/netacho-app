"""公式フィードの設定(netacho-sync の config/feed_sources.json)を読んで形を確かめる(依頼 12-1。詳細設計 3.3)。

設定はオーナーが書く値だが、誤りがあれば何もせずに止まる(終了コード 2)。表示するのは決まりの番号だけ。
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

from .schema import JsonFileError, has_bad_chars, parse_json_strict

MAX_CONFIG_BYTES = 64 * 1024
TOP_KEYS = frozenset({"watch_products", "sources"})
TOP_OPTIONAL_KEYS = frozenset({"watch_tiers", "notify"})  # 段2の一覧(依頼 18-5。K-065)・重要な速報のメール(詳細設計 3.16)
NOTIFY_KEYS = frozenset({"cvss_min", "outage_words"})
MAX_NOTIFY_WORDS = 20
TIER_KEYS = frozenset({"min_cvss", "words"})
REQUIRED_KEYS = frozenset({"id", "kind", "vendor", "product", "format", "url", "lang", "translate",
                           "filter", "enabled"})
OPTIONAL_KEYS = frozenset({"max_bytes", "max_age_days", "match"})

ID_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")  # 0002 の source_id の CHECK と同じ
KINDS = frozenset({"release", "eol", "change", "exam", "vuln", "outage"})
FORMATS = frozenset({"rss2", "atom", "rss1", "kev-json", "zendesk-json"})
LANGS = frozenset({"en", "ja"})
TRANSLATES = frozenset({"none", "title", "title+summary"})
FILTERS = frozenset({"all", "statuspage-incident", "watch-products", "watch-products-or-cvss9", "kev",
                     "source-match", "watch-tiers"})

MAX_SOURCES = 50
MAX_WATCH = 200
MAX_MATCH = 30  # 取得先ごとの語(source-match)。多すぎる設定は全件に近くなるので小さく
MAX_TIERS = 5  # watch_tiers の段の数
MAX_TIER_WORDS = 100  # 1つの段の語の数
MAX_CVSS = Decimal("10.0")
MIN_WATCH_LEN = 3  # 2字以下は部分一致で何にでも当たるので不可
MAX_WATCH_LEN = 60
MAX_NAME_LEN = 100
MAX_URL_LEN = 2000
DEFAULT_MAX_BYTES = 2 * 1024 * 1024
LIMIT_MAX_BYTES = 8 * 1024 * 1024
DEFAULT_MAX_AGE_DAYS = 14
LIMIT_MAX_AGE_DAYS = 90


class FeedConfigError(Exception):
    """設定が読めない・形が違う。code は E-FEED-CONFIG-*。"""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Source:
    id: str
    kind: str
    vendor: str
    product: str
    format: str
    url: str
    lang: str
    translate: str
    filter: str
    enabled: bool
    max_bytes: int = DEFAULT_MAX_BYTES
    max_age_days: int = DEFAULT_MAX_AGE_DAYS
    match: tuple[str, ...] = ()  # casefold したもの。filter が source-match のときだけ


@dataclass(frozen=True)
class WatchTier:
    """段2の一覧の1段:words のどれかに当たり、かつ cvss が min_cvss 以上なら入れる(filter watch-tiers)。"""
    min_cvss: Decimal
    words: tuple[str, ...]  # casefold したもの


@dataclass(frozen=True)
class NotifyRule:
    """重要な速報のメールの条件(詳細設計 3.16.2)。vuln は KEV か cvss_min 以上、outage は復旧済みでなく語を含む。"""
    cvss_min: Decimal
    outage_words: tuple[str, ...]  # casefold したもの


@dataclass(frozen=True)
class FeedConfig:
    watch_products: tuple[str, ...]  # casefold したもの
    sources: tuple[Source, ...]
    watch_tiers: tuple[WatchTier, ...] = ()
    notify: NotifyRule | None = None  # 無ければメールを送らない


def _is_int(v: Any) -> bool:
    # JSON の true・false は Python では int の仲間なので外す
    return isinstance(v, int) and not isinstance(v, bool)


def _choice(v: Any, allowed: frozenset[str], code: str) -> str:
    if not isinstance(v, str) or v not in allowed:
        raise FeedConfigError(code)
    return v


def _name(v: Any) -> str:
    if not isinstance(v, str) or not 1 <= len(v) <= MAX_NAME_LEN or has_bad_chars(v):
        raise FeedConfigError("E-FEED-CONFIG-NAME")
    return v


def _parse_watch(v: Any) -> tuple[str, ...]:
    """watch_products:1〜200 個、1つ 3〜60 字の文字列。部分一致に使うので casefold して持つ。"""
    if not isinstance(v, list) or not 1 <= len(v) <= MAX_WATCH:
        raise FeedConfigError("E-FEED-CONFIG-WATCH")
    out: list[str] = []
    for p in v:
        if (not isinstance(p, str) or not MIN_WATCH_LEN <= len(p.strip()) <= MAX_WATCH_LEN
                or has_bad_chars(p)):
            raise FeedConfigError("E-FEED-CONFIG-WATCH")
        out.append(p.strip().casefold())
    return tuple(out)


def _parse_match(v: Any) -> tuple[str, ...]:
    """取得先ごとの語。形の決まりは watch_products と同じ(1つ 3〜60 字。2字以下は何にでも当たるため)で、数は 1〜30。"""
    if not isinstance(v, list) or not 1 <= len(v) <= MAX_MATCH:
        raise FeedConfigError("E-FEED-CONFIG-MATCH")
    out = []
    for w in v:
        if (not isinstance(w, str) or not MIN_WATCH_LEN <= len(w.strip()) <= MAX_WATCH_LEN
                or has_bad_chars(w)):
            raise FeedConfigError("E-FEED-CONFIG-MATCH")
        out.append(w.strip().casefold())
    return tuple(out)


def _parse_min_cvss(v: Any) -> Decimal:
    """0.0〜10.0 の数(JSON の数。true・false・文字列は不可)。小数の誤差を避けるため、文字にしてから Decimal にする。"""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise FeedConfigError("E-FEED-CONFIG-TIERS")
    try:
        d = Decimal(str(v))
    except InvalidOperation:
        raise FeedConfigError("E-FEED-CONFIG-TIERS") from None
    if not d.is_finite() or not Decimal("0") <= d <= MAX_CVSS:
        raise FeedConfigError("E-FEED-CONFIG-TIERS")
    return d


def _parse_tiers(v: Any) -> tuple[WatchTier, ...]:
    """watch_tiers:1〜5 段。各段は min_cvss と words(1〜100 個、1つ 3〜60 字。watch_products と同じ決まり)だけを持つ。"""
    if not isinstance(v, list) or not 1 <= len(v) <= MAX_TIERS:
        raise FeedConfigError("E-FEED-CONFIG-TIERS")
    out: list[WatchTier] = []
    for t in v:
        if not isinstance(t, dict) or set(t) != TIER_KEYS:
            raise FeedConfigError("E-FEED-CONFIG-TIERS")
        words = t["words"]
        if not isinstance(words, list) or not 1 <= len(words) <= MAX_TIER_WORDS:
            raise FeedConfigError("E-FEED-CONFIG-TIERS")
        ws: list[str] = []
        for w in words:
            if (not isinstance(w, str) or not MIN_WATCH_LEN <= len(w.strip()) <= MAX_WATCH_LEN
                    or has_bad_chars(w)):
                raise FeedConfigError("E-FEED-CONFIG-TIERS")
            ws.append(w.strip().casefold())
        out.append(WatchTier(min_cvss=_parse_min_cvss(t["min_cvss"]), words=tuple(ws)))
    return tuple(out)


def _parse_notify(v: Any) -> NotifyRule:
    """notify:cvss_min(0〜10、小数第1位まで)と outage_words(1〜20 個、1つ 3〜60 字)だけを持つ。"""
    if not isinstance(v, dict) or set(v) != NOTIFY_KEYS:
        raise FeedConfigError("E-FEED-CONFIG-NOTIFY")
    try:
        cvss_min = _parse_min_cvss(v["cvss_min"])
    except FeedConfigError:
        raise FeedConfigError("E-FEED-CONFIG-NOTIFY") from None
    words = v["outage_words"]
    if not isinstance(words, list) or not 1 <= len(words) <= MAX_NOTIFY_WORDS:
        raise FeedConfigError("E-FEED-CONFIG-NOTIFY")
    try:
        parsed = tuple(_name(w).strip().casefold() for w in words)
    except FeedConfigError:
        raise FeedConfigError("E-FEED-CONFIG-NOTIFY") from None
    if any(not MIN_WATCH_LEN <= len(w) <= MAX_WATCH_LEN for w in parsed):
        raise FeedConfigError("E-FEED-CONFIG-NOTIFY")
    return NotifyRule(cvss_min=cvss_min, outage_words=parsed)


def _parse_source(obj: Any) -> Source:
    """取得先1つ。表に無いキー・足りないキー・型の違いは設定の誤り。"""
    if not isinstance(obj, dict):
        raise FeedConfigError("E-FEED-CONFIG-SOURCE-KEYS")
    keys = set(obj)
    if not REQUIRED_KEYS <= keys or not keys <= REQUIRED_KEYS | OPTIONAL_KEYS:
        raise FeedConfigError("E-FEED-CONFIG-SOURCE-KEYS")

    sid = obj["id"]
    if not isinstance(sid, str) or not ID_RE.fullmatch(sid):
        raise FeedConfigError("E-FEED-CONFIG-ID")
    url = obj["url"]
    if not isinstance(url, str) or not url.startswith("https://") or len(url) > MAX_URL_LEN:
        raise FeedConfigError("E-FEED-CONFIG-URL")
    enabled = obj["enabled"]
    if not isinstance(enabled, bool):
        raise FeedConfigError("E-FEED-CONFIG-ENABLED")

    max_bytes = obj.get("max_bytes", DEFAULT_MAX_BYTES)
    if not _is_int(max_bytes) or not 1 <= max_bytes <= LIMIT_MAX_BYTES:
        raise FeedConfigError("E-FEED-CONFIG-MAX-BYTES")
    max_age = obj.get("max_age_days", DEFAULT_MAX_AGE_DAYS)
    if not _is_int(max_age) or not 1 <= max_age <= LIMIT_MAX_AGE_DAYS:
        raise FeedConfigError("E-FEED-CONFIG-MAX-AGE")

    filt = _choice(obj["filter"], FILTERS, "E-FEED-CONFIG-FILTER")
    # match は source-match のときだけ置ける(置き忘れ・別の filter への置き残しを設定の誤りにする)
    if filt == "source-match":
        match = _parse_match(obj.get("match"))
    elif "match" in obj:
        raise FeedConfigError("E-FEED-CONFIG-MATCH")
    else:
        match = ()

    return Source(
        id=sid,
        kind=_choice(obj["kind"], KINDS, "E-FEED-CONFIG-KIND"),
        vendor=_name(obj["vendor"]),
        product=_name(obj["product"]),
        format=_choice(obj["format"], FORMATS, "E-FEED-CONFIG-FORMAT"),
        url=url,
        lang=_choice(obj["lang"], LANGS, "E-FEED-CONFIG-LANG"),
        translate=_choice(obj["translate"], TRANSLATES, "E-FEED-CONFIG-TRANSLATE"),
        filter=filt,
        enabled=enabled,
        max_bytes=max_bytes,
        max_age_days=max_age,
        match=match,
    )


def parse_feed_config(obj: Any) -> FeedConfig:
    """設定の全体を確かめる。1つでも外れたら FeedConfigError(何もしないで止まるため)。"""
    if not isinstance(obj, dict) or not TOP_KEYS <= set(obj) <= TOP_KEYS | TOP_OPTIONAL_KEYS:
        raise FeedConfigError("E-FEED-CONFIG-KEYS")
    watch = _parse_watch(obj["watch_products"])
    tiers = _parse_tiers(obj["watch_tiers"]) if "watch_tiers" in obj else ()
    raw_sources = obj["sources"]
    if not isinstance(raw_sources, list) or not 1 <= len(raw_sources) <= MAX_SOURCES:
        raise FeedConfigError("E-FEED-CONFIG-SOURCES")
    sources = [_parse_source(s) for s in raw_sources]
    ids = [s.id for s in sources]
    if len(set(ids)) != len(ids):
        raise FeedConfigError("E-FEED-CONFIG-ID")
    # watch-tiers の取得先があるのに watch_tiers が無い設定は誤り(書き忘れで段2が黙って外れるのを防ぐ。source-match と同じ決まり)
    if not tiers and any(s.filter == "watch-tiers" for s in sources):
        raise FeedConfigError("E-FEED-CONFIG-TIERS")
    notify = _parse_notify(obj["notify"]) if "notify" in obj else None
    return FeedConfig(watch_products=watch, sources=tuple(sources), watch_tiers=tiers, notify=notify)


def load_feed_config(path: str) -> FeedConfig:
    """64 KB までのファイルを、同じキー・NaN を拒んで読む(config.py と同じ読み方)。"""
    try:
        with open(path, "rb") as f:
            raw = f.read(MAX_CONFIG_BYTES + 1)
    except OSError:
        raise FeedConfigError("E-FEED-CONFIG-READ") from None
    if len(raw) > MAX_CONFIG_BYTES:
        raise FeedConfigError("E-FEED-CONFIG-READ")
    try:
        obj = parse_json_strict(raw)
    except JsonFileError:
        raise FeedConfigError("E-FEED-CONFIG-JSON") from None
    return parse_feed_config(obj)
