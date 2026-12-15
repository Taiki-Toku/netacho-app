"""公式フィードの解析と検査の試験。TST-FEED-02〜09。見本は tests/data/feed/ の架空の値だけ。"""

from __future__ import annotations

import datetime as dt
import json
import pyexpat
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from nodal_sync import feedparse
from nodal_sync.feedconfig import Source, WatchTier
from nodal_sync.feedparse import Entry, entry_id, parse_feed

DATA = Path(__file__).resolve().parent / "data" / "feed"
NOW = dt.datetime(2026, 11, 20, 12, 0, tzinfo=dt.timezone.utc)
UTC = dt.timezone.utc
WATCH = ("exampleguard", "samplekit")


def src(**over: Any) -> Source:
    base: dict[str, Any] = dict(id="example-status", kind="outage", vendor="Example", product="Example Cloud",
                                format="atom", url="https://status.example.com/history.atom", lang="en",
                                translate="title+summary", filter="all", enabled=True)
    base.update(over)
    return Source(**base)


def data(name: str) -> bytes:
    return (DATA / name).read_bytes()


def by_title(entries: list[Entry]) -> dict[str, Entry]:
    return {e.title: e for e in entries}


# ---------------------------------------------------------------
# TST-FEED-02:形ごとの読み方
# ---------------------------------------------------------------
def test_tst_feed_02_atom_statuspage() -> None:
    """TST-FEED-02:Atom の id・title・link(alternate か rel なし)・content・published/updated。"""
    s = src(filter="statuspage-incident")
    res = parse_feed(s, data("statuspage.atom"), WATCH, NOW)
    assert res.error is None and res.read == 3 and res.filtered == 1 and not res.invalid
    e = by_title(res.entries)
    a = e["Fictional delays in the sample service"]
    assert a.id == entry_id("example-status", "tag:status.example.com,2005:Incident/1001")
    assert a.url == "https://status.example.com/incidents/1001"
    # <br> が改行になり、日時と状態の語がくっつかない
    assert a.summary == ("Nov 20, 10:00 UTC\nResolved - This fictional incident has been resolved.\n"
                         "Nov 20, 09:00 UTC\nInvestigating - We are looking into fictional delays.")
    assert a.published_at == dt.datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
    assert a.status == "復旧済み"
    assert (a.vendor, a.product, a.cve_ids, a.severity, a.cvss, a.exploited) == (
        "Example", "Example Cloud", [], None, None, False)
    b = e["Fictional errors & retries"]   # title type="html" のタグと実体参照が除かれる
    assert b.url is None                  # http の link はリンクにしない(記事は残す)
    assert b.summary == "Monitoring - A fictional fix has been applied."   # content が無ければ summary
    assert b.published_at == dt.datetime(2026, 11, 18, 3, 0, tzinfo=UTC)   # published が無ければ updated
    assert b.status == "監視中"


@pytest.mark.parametrize("summary,want", [
    ("Jun 22, 09:06 CDT Investigating - Fictional engineers are looking into it.", "調査中"),
    ("Nov 3, 10:00 UTC Resolved - A fictional fix is complete.", "復旧済み"),
    ("Monitoring - A fictional fix has been applied.", "監視中"),
    ("Nov 3, 10:00 UTC\nidentified - A fictional cause was found.", "原因を特定"),  # 大文字・小文字を区別しない
    ("Nov 3, 10:00 UTC\nUpdate - Fictional work continues.", "更新"),
    ("A fictional note without any state word.", ""),
    ("Unresolved - fictional text.", ""),               # 語の途中には当たらない
    ("Nov 3, 10:00 UTC Resolvedx - fictional text.", ""),  # 別の語(語の後ろが空白でない)
    ("Nov 3, 11:00 UTC\nResolved - fictional fix.\nNov 3, 10:00 UTC\nInvestigating - fictional look.", "復旧済み"),
])
def test_tst_feed_02_statuspage_status(summary: str, want: str) -> None:
    """TST-FEED-02:statuspage の状態は、本文で最初に現れる「状態の語 - 」で決める。"""
    assert feedparse.statuspage_status(summary) == want


def test_tst_feed_02_statuspage_status_after_2000() -> None:
    """TST-FEED-02:保存する summary の先頭 2,000 字より後にだけ状態の語があるときは空。"""
    s = src(filter="statuspage-incident")
    long = "x" * feedparse.MAX_SUMMARY + " Resolved - fictional."
    body = ('<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">'
            '<entry><id>tag:x,2005:Incident/1</id><title>Fictional long</title>'
            f'<summary>{long}</summary></entry></feed>').encode()
    res = parse_feed(s, body, WATCH, NOW)
    assert res.error is None and len(res.entries) == 1
    assert res.entries[0].status == ""
    assert feedparse.statuspage_status(long) == "復旧済み"  # 切る前なら当たる(切ってから渡していることの確認)


def test_tst_feed_02_rss2() -> None:
    """TST-FEED-02:RSS 2.0 の guid(無ければ link)・title・link・description・pubDate。"""
    res = parse_feed(src(format="rss2"), data("status.rss"), WATCH, NOW)
    assert res.error is None and len(res.entries) == 2
    a, b = res.entries
    assert a.id == entry_id("example-status", "https://cloud.example.com/status#a1")
    assert a.title == "Fictional service issue in Region A"
    assert a.url == "https://cloud.example.com/status/a1"
    assert a.summary == "Fictional latency & errors."
    assert a.published_at == dt.datetime(2026, 11, 20, 8, 30, tzinfo=UTC)
    assert a.status == ""  # statuspage の filter でなければ status は空
    assert b.id == entry_id("example-status", "https://cloud.example.com/status/a2")
    assert b.published_at is None  # 読めない日付


def test_tst_feed_02_rss1_jvn() -> None:
    """TST-FEED-02:RSS 1.0 の rdf:about・title・link・description・dc:date と、JVN の sec:cvss。"""
    s = src(id="jvn-new", kind="vuln", format="rss1", lang="ja", translate="none", filter="all",
            vendor="JVN", product="JVN iPedia")
    res = parse_feed(s, data("jvn.rdf"), WATCH, NOW)
    assert res.error is None and len(res.entries) == 2
    a, b = res.entries
    assert a.id == entry_id("jvn-new", "https://jvndb.example.jp/JVNDB-2026-900001")
    assert a.title == "架空製品 ExampleGuard における認証回避の脆弱性"
    assert a.url == "https://jvndb.example.jp/JVNDB-2026-900001"
    assert a.published_at == dt.datetime(2026, 11, 19, 1, 0, tzinfo=UTC)
    assert a.cve_ids == ["CVE-2026-90001"]
    assert (a.cvss, a.severity) == (Decimal("9.8"), "critical")  # score の最大値と、その severity
    assert a.exploited is False
    assert b.cve_ids == ["CVE-2026-90002"]  # 小文字の cve- も大文字にそろえて拾う
    assert (b.cvss, b.severity) == (Decimal("5.3"), "medium")


def test_tst_feed_02_rss1_alert_jp() -> None:
    """TST-FEED-02・21:国内の注意喚起の一覧の形(注意喚起と週報が同じフィード、dc:date に秒が無い)。
    source-match の「注意喚起:」で注意喚起だけを入れ、週報は本文や見出しに「注意喚起」とあっても入れない。"""
    s = src(id="jpcert-alert", kind="vuln", format="rss1", lang="ja", translate="none",
            filter="source-match", match=("注意喚起:",), vendor="JPCERT/CC", product="注意喚起")
    res = parse_feed(s, data("alert_jp.rdf"), WATCH, NOW)
    assert res.error is None and not res.invalid
    assert (res.read, res.filtered, len(res.entries)) == (4, 2, 2)
    a, b = res.entries
    assert a.id == entry_id("jpcert-alert", "https://cert.example.jp/at/2026/at269001.html")
    assert a.url == "https://cert.example.jp/at/2026/at269001.html"
    assert a.published_at == dt.datetime(2026, 11, 20, 4, 43, tzinfo=UTC)  # 秒の無い +09:00 も読む
    assert a.cve_ids == ["CVE-2026-90011"]
    assert b.url == "https://cert.example.jp/at/2026/at269002.html" and b.cve_ids == []
    assert all(e.url and e.url.startswith("https://") for e in res.entries)


def test_tst_feed_02_rss1_security_alert_jp() -> None:
    """TST-FEED-02:国内の重要なセキュリティ情報の一覧の形(channel の rdf:about が相対パス、同じ rdf:about の項目が2つ)。
    相対パスは channel だけなので記事の url は絶対 URL のまま。同じ項目は先に出た方(更新)だけを入れ、もう一方は不正(重複)に数える。"""
    s = src(id="ipa-alert", kind="vuln", format="rss1", lang="ja", translate="none", filter="all",
            vendor="IPA", product="重要なセキュリティ情報")
    res = parse_feed(s, data("security_alert_jp.rdf"), WATCH, NOW)
    assert res.error is None
    assert res.read == 2 and dict(res.invalid) == {"E-ITEM-DUP": 1}
    first = by_title(res.entries)["更新：架空製品 ExampleGuard の脆弱性対策について(2026年11月)"]
    assert first.id == entry_id("ipa-alert", "https://sec.example.jp/security-alert/2026/1118-example.html")
    assert first.published_at == dt.datetime(2026, 11, 19, 15, 0, tzinfo=UTC)
    assert len({e.id for e in res.entries}) == 2
    assert all(e.url and e.url.startswith("https://sec.example.jp/") for e in res.entries)

def test_tst_feed_02_kev_json() -> None:
    """TST-FEED-02:KEV の cveID・title の組み立て・NVD の URL・dateAdded・vendor/product・exploited。"""
    s = src(id="cisa-kev", kind="vuln", format="kev-json", filter="kev", vendor="CISA", product="KEV")
    res = parse_feed(s, data("kev.json"), WATCH, NOW)
    assert res.error is None and res.invalid == {"E-ITEM-CVE": 1}
    a = res.entries[0]
    assert a.id == entry_id("cisa-kev", "CVE-2026-90001")
    assert a.title == "ExampleVendor ExampleGuard: ExampleGuard Fictional Authentication Bypass"
    assert a.url == "https://nvd.nist.gov/vuln/detail/CVE-2026-90001"
    assert a.summary == "Fictional authentication bypass in a sample product."
    assert a.published_at == dt.datetime(2026, 11, 19, tzinfo=UTC)
    assert (a.vendor, a.product) == ("ExampleVendor", "ExampleGuard")
    assert (a.exploited, a.severity, a.cvss, a.cve_ids) == (True, None, None, ["CVE-2026-90001"])
    # 古い記事は解析では残り、split_old で外れる(3.6)
    keep, old = feedparse.split_old(res.entries, 14, NOW)
    assert old == 1 and [e.cve_ids for e in keep] == [["CVE-2026-90001"]]


def test_tst_feed_02_wrong_shape() -> None:
    """形の違うもの(rss と言って Atom・KEV でない JSON)は、その取得先の失敗。"""
    assert parse_feed(src(format="rss2"), data("statuspage.atom"), WATCH, NOW).error == "E-PARSE-SHAPE"
    assert parse_feed(src(format="rss1"), data("status.rss"), WATCH, NOW).error == "E-PARSE-SHAPE"
    kev = src(kind="vuln", format="kev-json", filter="kev")
    assert parse_feed(kev, b'{"x": []}', WATCH, NOW).error == "E-PARSE-SHAPE"
    assert parse_feed(kev, b"{not json", WATCH, NOW).error == "E-PARSE-JSON"
    assert parse_feed(kev, b'{"a": 1, "a": 2}', WATCH, NOW).error == "E-PARSE-JSON"
    assert parse_feed(src(), b"<feed", WATCH, NOW).error == "E-PARSE-XML"
    assert parse_feed(src(), b"<feed>&undefined;</feed>", WATCH, NOW).error == "E-PARSE-XML"


# ---------------------------------------------------------------
# TST-FEED-03:DOCTYPE・ENTITY
# ---------------------------------------------------------------
BILLION_LAUGHS = b"""<?xml version="1.0"?>
<!DOCTYPE lolz [
 <!ENTITY lol "lol">
 <!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
 <!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">
]>
<rss version="2.0"><channel><item><title>&lol3;</title><guid>g</guid></item></channel></rss>"""


@pytest.mark.parametrize("body", [
    BILLION_LAUGHS,
    b'<?xml version="1.0"?><!DOCTYPE rss SYSTEM "https://evil.example.com/x.dtd"><rss/>',
    b'<?xml version="1.0"?><!doctype rss><rss version="2.0"><channel/></rss>',
    b'<rss version="2.0"><channel/></rss>' + b" " * 8192 + b"<!-- <!EnTiTy x 'y'> -->",
], ids=["billion-laughs", "external-dtd", "lowercase", "after-4kb"])
def test_tst_feed_03_dtd_is_rejected(body: bytes, monkeypatch: pytest.MonkeyPatch) -> None:
    """TST-FEED-03:DOCTYPE・ENTITY を含む XML は、解析せずに E-PARSE-DTD(先頭 4 KB の後でも)。"""
    called: list[bytes] = []
    real = feedparse.ET.fromstring

    def spy(b: bytes) -> Any:
        called.append(b)
        return real(b)

    monkeypatch.setattr(feedparse.ET, "fromstring", spy)
    for fmt in ("rss2", "atom", "rss1"):
        assert parse_feed(src(format=fmt), body, WATCH, NOW).error == "E-PARSE-DTD"
    assert called == []


@pytest.mark.parametrize("body", [
    '<?xml version="1.0" encoding="UTF-16"?><rss version="2.0"/>'.encode("utf-16"),
    b'<?xml version="1.0" encoding="UTF-7"?><rss version="2.0"/>',
    b'<?xml version="1.0" encoding="cp037"?><rss version="2.0"/>',
], ids=["utf-16", "utf-7", "ebcdic"])
def test_tst_feed_03_non_ascii_compatible_encoding(body: bytes) -> None:
    """TST-FEED-03:DOCTYPE の検査がすり抜けうる文字コード(UTF-16・UTF-7・EBCDIC)は読まない。"""
    assert parse_feed(src(format="rss2"), body, WATCH, NOW).error == "E-PARSE-XML"


# ---------------------------------------------------------------
# TST-FEED-04:Expat の版(終了コード 2 は test_feed_main)
# ---------------------------------------------------------------
@pytest.mark.parametrize("version,ok", [
    ("expat_2.7.2", True), ("expat_2.7.10", True), ("expat_3.0.0", True),
    ("expat_2.7.1", False), ("expat_2.6.4", False), ("expat_1.95.8", False), ("unknown", False),
])
def test_tst_feed_04_expat_version_rule(version: str, ok: bool) -> None:
    """TST-FEED-04:2.7.2 以上だけを通す(読めない版は通さない)。"""
    assert feedparse.expat_ok(version) is ok


def test_tst_feed_04_this_python_has_expat_2_7_2() -> None:
    """TST-FEED-04:今の Python の pyexpat.EXPAT_VERSION が 2.7.2 以上(CI と本番のワークフローの Python)。

    GitHub Actions(CI=true)では必ず確かめる。それ以外(開発の VM の OS の Python など)で古いときは skip にする。
    """
    import os
    in_ci = os.environ.get("CI") == "true" or os.environ.get("NODAL_REQUIRE_DB") == "1"
    if not feedparse.expat_ok(pyexpat.EXPAT_VERSION) and not in_ci:
        pytest.skip(f"この Python の Expat は {pyexpat.EXPAT_VERSION}(CI で確かめる)")
    assert feedparse.expat_ok(pyexpat.EXPAT_VERSION), pyexpat.EXPAT_VERSION
    assert feedparse.expat_version() == pyexpat.EXPAT_VERSION


# ---------------------------------------------------------------
# TST-FEED-05・06:文字・URL・日付
# ---------------------------------------------------------------
def rss_item(title: str = "t", link: str = "https://news.example.com/a", desc: str = "d",
             pub: str = "Fri, 20 Nov 2026 08:30:00 GMT", guid: str | None = "g1") -> bytes:
    g = f"<guid>{guid}</guid>" if guid is not None else ""
    return (f'<rss version="2.0"><channel><item><title>{title}</title><link>{link}</link>'
            f"<description>{desc}</description><pubDate>{pub}</pubDate>{g}</item></channel></rss>").encode()


def one(body: bytes, **over: Any) -> Entry:
    res = parse_feed(src(**{"format": "rss2", **over}), body, WATCH, NOW)
    assert res.error is None and len(res.entries) == 1, (res.error, res.invalid)
    return res.entries[0]


def test_tst_feed_05_tags_entities_control_chars() -> None:
    """TST-FEED-05:タグ・実体参照・制御文字が除かれ、空白がまとまる。script の中身は残らない。"""
    # XML 1.0 は制御文字をそのまま持てないので、HTML の実体参照(&#x7; など)として入れる
    e = one(rss_item(title="&lt;b&gt;Bold&lt;/b&gt;  &amp;amp;\t title&amp;#x7;",
                     desc="&lt;p&gt;line1&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;p&gt;line2  x&lt;/p&gt;"
                          "&amp;#x1b;[31m"))
    assert e.title == "Bold & title"
    assert e.summary == "line1\nline2 x[31m"
    assert "\x1b" not in e.summary and "alert" not in e.summary
    # 文字そのものの制御文字・対になっていないサロゲートも除く(改行・タブは空白の扱い)
    assert feedparse.clean_text("a\x07b\x1bc\ud800d\x00e\r\nf", single_line=True) == "abcde f"
    assert feedparse.clean_text("a\x07b\n\n\tc", single_line=False) == "ab\nc"
    # 文字の向きを変える制御文字(見た目の偽装)も除く。URL に入っていればリンクにしない
    assert feedparse.clean_text("abc\u202edef\u2066g", single_line=True) == "abcdefg"
    assert feedparse.clean_url("https://news.example.com/\u202egpj.exe") is None


def test_tst_feed_05_lengths() -> None:
    """TST-FEED-05:title は 500 字、summary は 2,000 字で切る(0002 の CHECK)。"""
    e = one(rss_item(title="あ" * 600, desc="い" * 2500))
    assert e.title == "あ" * 500 and e.summary == "い" * 2000


@pytest.mark.parametrize("link,want", [
    ("https://news.example.com/a?x=1&amp;y=2", "https://news.example.com/a?x=1&y=2"),
    ("http://news.example.com/a", None),
    ("javascript:alert(1)", None),
    ("data:text/html,x", None),
    ("https://news.example.com/a b", None),
    ("https://", None),
    ("https://news.example.com/" + "a" * 2000, None),
    ("", None),
])
def test_tst_feed_05_url(link: str, want: str | None) -> None:
    """TST-FEED-05:https で 2,000 字以内のときだけ url に入れる。それ以外は null で、記事は残す。"""
    assert one(rss_item(link=link, guid="g1")).url == want


@pytest.mark.parametrize("pub,want", [
    ("Fri, 20 Nov 2026 08:30:00 +0900", dt.datetime(2026, 11, 19, 23, 30, tzinfo=UTC)),
    ("Fri, 20 Nov 2026 08:30:00 -0000", dt.datetime(2026, 11, 20, 8, 30, tzinfo=UTC)),
    ("Sat, 21 Nov 2026 11:00:00 GMT", dt.datetime(2026, 11, 21, 11, 0, tzinfo=UTC)),  # 1 日以内の先は残す
    ("Sun, 22 Nov 2026 13:00:00 GMT", None),   # 1 日を超えて先
    ("2026-11-20", None),                      # RFC 822 でない
    ("Fri, 99 Nov 2026 08:30:00 GMT", None),
    ("", None),
    ("2026-11-20T08:30:00+09:00", dt.datetime(2026, 11, 19, 23, 30, tzinfo=UTC)),  # ISO 8601(K-079)
    ("2026-11-22T13:00:00Z", None),            # ISO 8601 で 1 日を超えて先
    ("2026-11-20T08:30:00", None),             # ISO 8601 で時差なし
])
def test_tst_feed_06_rss2_dates(pub: str, want: dt.datetime | None) -> None:
    """TST-FEED-06:読めない・未来(今より 1 日を超えて先)の公開日は null。"""
    assert one(rss_item(pub=pub)).published_at == want


# ---- TST-FEED-22:RSS 2.0 の pubDate が ISO 8601 の発表元(K-079) ----
def test_tst_feed_22_rss2_pubdate_iso8601() -> None:
    now = NOW
    # RFC 822 は今までどおり
    assert feedparse.parse_rfc822("Wed, 18 Nov 2026 00:00:00 GMT", now) is not None
    # ISO 8601(Z・ミリ秒つき)も読む
    d = feedparse.parse_rfc822("2026-11-18T22:30:00.000Z", now)
    assert d is not None and d.isoformat() == "2026-11-18T22:30:00+00:00"
    # どちらでも読めなければ None。日付だけ・時差の無いものも読まない
    for bad in ("not a date", "2026-11-18", "2026-11-18T22:30:00",
                "2026-13-01T00:00Z", "2026-11-18T22:30+24:00", "2026-11-18T22:30+99:00",   # 形は合うが値がおかしい
                "2026-11-18T22:30:00.1234567Z", "2026-11-18T22:30:00z", "2026-11-18T22:30:00+0900",
                "2026-11-18 22:30:00Z"):                                                   # 正規表現で弾く形
        assert feedparse.parse_rfc822(bad, now) is None
    # 秒の無い形も読む
    assert feedparse.parse_rfc822("2026-11-18T22:30Z", now) is not None
    # 先の日時は今までどおり None
    assert feedparse.parse_rfc822("2099-01-01T00:00:00Z", now) is None


def test_tst_feed_22_rss2_iso_pubdate_is_age_filtered() -> None:
    # 公開日が読めるので、max_age_days より古い記事は入らない(読めないと古い記事も入ってしまう)
    old = (NOW - dt.timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    new = (NOW - dt.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    body = ('<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>'
            f'<item><title>old</title><pubDate>{old}</pubDate><link>https://example.com/o</link><guid>o</guid></item>'
            f'<item><title>new</title><pubDate>{new}</pubDate><link>https://example.com/n</link><guid>n</guid></item>'
            '</channel></rss>').encode()
    res = parse_feed(src(kind="vuln", format="rss2", filter="all"), body, WATCH, NOW)
    kept, old_count = feedparse.split_old(res.entries, 14, NOW)
    assert [e.title for e in kept] == ["new"] and old_count == 1


def test_tst_feed_06_iso_and_kev_dates() -> None:
    """TST-FEED-06:ISO 8601(Atom・dc:date)と KEV の日付。"""
    assert feedparse.parse_iso("2026-11-20T01:02:03Z", NOW) == dt.datetime(2026, 11, 20, 1, 2, 3, tzinfo=UTC)
    assert feedparse.parse_iso("2026-11-20", NOW) == dt.datetime(2026, 11, 20, tzinfo=UTC)
    assert feedparse.parse_iso("2030-01-01T00:00:00Z", NOW) is None
    assert feedparse.parse_iso("yesterday", NOW) is None
    assert feedparse.parse_day("2026-11-19", NOW) == dt.datetime(2026, 11, 19, tzinfo=UTC)
    assert feedparse.parse_day("2026-02-30", NOW) is None
    assert feedparse.parse_day("2027-01-01", NOW) is None
    assert feedparse.parse_day(20261119, NOW) is None


# ---------------------------------------------------------------
# TST-FEED-07:CVE と JVN の CVSS
# ---------------------------------------------------------------
def test_tst_feed_07_cve_extraction() -> None:
    """TST-FEED-07:重複を除き、大文字にそろえ、4〜7 桁だけ、50 個まで。"""
    text = ("CVE-2026-1234 cve-2026-1234 CVE-2026-1234567 CVE-2026-12345678 CVE-2026-123 "
            "XCVE-2026-5555 CVE-26-1234 CVE-2026-7777.")
    assert feedparse.find_cves([text]) == ["CVE-2026-1234", "CVE-2026-1234567", "CVE-2026-7777"]
    many = " ".join(f"CVE-2026-{10000 + i}" for i in range(60))
    got = feedparse.find_cves([many])
    assert len(got) == 50 and got[0] == "CVE-2026-10000" and got[-1] == "CVE-2026-10049"
    # 脆弱性でない取得先では CVE を拾わない(0002 の feed_vuln_only)
    e = one(rss_item(title="Fictional CVE-2026-1111 note"))
    assert e.cve_ids == []
    e = one(rss_item(title="Fictional CVE-2026-1111 note"), kind="vuln")
    assert e.cve_ids == ["CVE-2026-1111"] and e.cvss is None and e.severity is None


def jvn_item(cvss: str, title: str = "t", desc: str = "d") -> bytes:
    return ('<rdf:RDF xmlns="http://purl.org/rss/1.0/" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" '
            'xmlns:sec="http://jvn.jp/rss/mod_sec/3.0/">'
            f'<item rdf:about="https://jvndb.example.jp/X"><title>{title}</title><link>https://jvndb.example.jp/X</link>'
            f"<description>{desc}</description>{cvss}</item></rdf:RDF>").encode()


def test_tst_feed_07_kev_cve_ids_is_only_cve_id() -> None:
    """TST-FEED-07:KEV の cve_ids は [cveID](大文字にそろえる)だけ。本文・題に書かれた CVE は拾わない。"""
    kev = {"vulnerabilities": [{
        "cveID": "cve-2026-90011", "vendorProject": "V", "product": "P",
        "vulnerabilityName": "Fictional issue related to CVE-2026-90013",
        "shortDescription": "Fictional chain with CVE-2026-90012.", "dateAdded": "2026-11-19"}]}
    res = parse_feed(src(id="example-kev", kind="vuln", format="kev-json", filter="kev"),
                     json.dumps(kev).encode(), WATCH, NOW)
    e = res.entries[0]
    assert e.cve_ids == ["CVE-2026-90011"]
    assert e.id == entry_id("example-kev", "CVE-2026-90011")
    assert e.url == "https://nvd.nist.gov/vuln/detail/CVE-2026-90011"


REF = ('<sec:references source="NVD" id="CVE-2026-90021">'
       "https://nvd.example.org/vuln/detail/CVE-2026-90021</sec:references>")


@pytest.mark.parametrize("extra,want", [
    (REF, ["CVE-2026-90021"]),                                                   # 参照があれば参照だけ
    (REF + '<sec:references source="CVE" id="CVE-2026-90024"/>', ["CVE-2026-90021", "CVE-2026-90024"]),
    ("", ["CVE-2026-90022", "CVE-2026-90023"]),                                  # 参照が無ければ題と本文
    ("<sec:identifier>JVNDB-2026-900009 CVE-2026-90025</sec:identifier>",
     ["CVE-2026-90022", "CVE-2026-90023"]),                                     # 参照でない要素は使わない
], ids=["refs", "two-refs", "no-refs", "identifier-only"])
def test_tst_feed_07_jvn_cves_from_references(extra: str, want: list[str]) -> None:
    """TST-FEED-07:JVN の cve_ids は sec:references の CVE。無いときだけ title と summary から拾う。"""
    e = one(jvn_item(extra, title="Fictional CVE-2026-90022 note", desc="Mentions CVE-2026-90023."),
            format="rss1", kind="vuln")
    assert e.cve_ids == want


@pytest.mark.parametrize("cvss,want", [
    ('<sec:cvss score="4.0" severity="Medium"/><sec:cvss score="10.0" severity="CRITICAL"/>',
     (Decimal("10.0"), "critical")),
    ('<sec:cvss score="9.0" severity="Emergency"/>', (Decimal("9.0"), None)),
    ('<sec:cvss score="11" severity="High"/>', (None, None)),
    ('<sec:cvss score="NaN" severity="High"/>', (None, None)),
    ('<sec:cvss severity="High"/>', (None, None)),
    ("", (None, None)),
])
def test_tst_feed_07_jvn_cvss(cvss: str, want: tuple[Decimal | None, str | None]) -> None:
    """TST-FEED-07:sec:cvss の score の最大値を cvss、その severity を小文字で(4種類以外は null)。"""
    e = one(jvn_item(cvss), format="rss1", kind="vuln")
    assert (e.cvss, e.severity) == want


# ---------------------------------------------------------------
# TST-FEED-08:filter
# ---------------------------------------------------------------
def test_tst_feed_08_filters() -> None:
    """TST-FEED-08:filter の5種類。statuspage の計画メンテナンスが外れる。"""
    pf = feedparse.passes_filter
    assert pf("all", "x", "THIS IS A SCHEDULED EVENT", None, WATCH)
    assert pf("kev", "x", "y", None, WATCH)
    assert not pf("statuspage-incident", "x", "Scheduled - This Is A Scheduled Event.", None, WATCH)
    assert pf("statuspage-incident", "x", "Resolved - fixed.", None, WATCH)
    assert pf("watch-products", "Update for EXAMPLEGUARD", "", None, WATCH)
    assert pf("watch-products", "x", "about samplekit 2", None, WATCH)
    assert not pf("watch-products", "Other product", "nothing", Decimal("9.9"), WATCH)
    assert pf("watch-products-or-cvss9", "Other", "nothing", Decimal("9.0"), WATCH)
    assert not pf("watch-products-or-cvss9", "Other", "nothing", Decimal("8.9"), WATCH)
    assert not pf("watch-products-or-cvss9", "Other", "nothing", None, WATCH)
    assert pf("watch-products-or-cvss9", "ExampleGuard", "", None, WATCH)


@pytest.mark.parametrize("summary,keep", [
    ("Nov 19, 16:50 UTC Scheduled - We will be performing fictional maintenance.", False),
    ("Nov 19, 16:50 UTC\nscheduled - fictional maintenance.", False),    # 大文字・小文字を区別しない
    ("Nov 19, 17:00 UTC\nIn progress - Fictional maintenance is underway.\n"
     "Nov 19, 16:50 UTC\nScheduled - fictional plan.", False),
    ("Nov 19, 17:00 UTC In \t progress - fictional work.", False),       # 語の間は空白1つ以上
    ("Nov 19, 18:00 UTC\nVerifying - Fictional checks.\nNov 19, 17:00 UTC\nIn progress - fictional work.", False),
    ("Nov 19, 19:00 UTC\nCompleted - Fictional maintenance is done.\n"
     "Nov 19, 16:50 UTC\nScheduled - fictional plan.", False),
    ("Nov 20, 10:00 UTC\nResolved - Fictional fix.\nNov 19, 16:50 UTC\nScheduled - fictional plan.", True),
    ("Nov 20, 10:00 UTC\nInvestigating - Fictional look. THIS IS A SCHEDULED EVENT", False),  # 今までどおり
    ("Rescheduled - fictional text.", True),           # 語の途中は計画メンテナンスとして扱わない
    ("Inprogress - fictional text.", True),            # 語の間に空白が無いものは当たらない
    ("Nov 19, 16:50 UTC Scheduledx - fictional text.", True),
    ("A fictional note without any state word.", True),
])
def test_tst_feed_08_statuspage_maintenance(summary: str, keep: bool) -> None:
    """TST-FEED-08:statuspage の計画メンテナンスは、最初の状態の語か THIS IS A SCHEDULED EVENT で外す。"""
    assert feedparse.passes_filter("statuspage-incident", "x", summary, None, WATCH) is keep
    # 計画メンテナンスの語は status にしない
    if not keep and "SCHEDULED EVENT" not in summary:
        assert feedparse.statuspage_status(summary) == ""


def test_tst_feed_08_statuspage_maintenance_after_2000() -> None:
    """TST-FEED-08:計画メンテナンスの語が先頭 2,000 字より後にだけあるときは外さない。"""
    long = "x" * feedparse.MAX_SUMMARY + " Scheduled - fictional."
    assert feedparse.passes_filter("statuspage-incident", "x", long, None, WATCH)


def test_tst_feed_08_statuspage_scheduled_mark_whole_summary() -> None:
    """TST-FEED-08:THIS IS A SCHEDULED EVENT は今までどおり summary 全体で見る(2,000 字より後でも外す)。"""
    long = "x" * feedparse.MAX_SUMMARY + " THIS IS A SCHEDULED EVENT"
    assert not feedparse.passes_filter("statuspage-incident", "x", long, None, WATCH)


def test_tst_feed_08_statuspage_incident_then_scheduled_status() -> None:
    """TST-FEED-08:最初が障害の語なら入れ、status は障害の語で決まる(後ろの Scheduled は使わない)。"""
    summary = "Nov 20, 10:00 UTC\nResolved - Fictional fix.\nNov 19, 16:50 UTC\nScheduled - fictional plan."
    assert feedparse.passes_filter("statuspage-incident", "x", summary, None, WATCH)
    assert feedparse.statuspage_status(summary) == "復旧済み"


def test_tst_feed_08_statuspage_regex_long_input() -> None:
    """TST-FEED-08:長い入力(空白の連続・語の繰り返し)でも状態の語の探し方が遅くならない。"""
    import time
    hostile = ("in " + " " * 5000 + "progress" + " " * 5000) * 20 + "scheduled " * 5000
    start = time.monotonic()
    feedparse.is_statuspage_maintenance(hostile)
    feedparse.statuspage_status(hostile)
    assert time.monotonic() - start < 1.0


def test_tst_feed_08_jvn_with_watch_filter() -> None:
    """TST-FEED-08:JVN の見本で watch-products-or-cvss9。CVSS 9.8 の記事と、製品名に当たる記事が入る。"""
    s = src(id="jvn-new", kind="vuln", format="rss1", lang="ja", filter="watch-products-or-cvss9")
    res = parse_feed(s, data("jvn.rdf"), ("samplekit-not-here",), NOW)
    assert [e.cvss for e in res.entries] == [Decimal("9.8")] and res.filtered == 1
    res = parse_feed(s, data("jvn.rdf"), ("samplekit",), NOW)
    assert len(res.entries) == 2 and res.filtered == 0


# ---------------------------------------------------------------
# TST-FEED-09:不正な記事
# ---------------------------------------------------------------
def test_tst_feed_09_invalid_items_are_counted() -> None:
    """TST-FEED-09:不正な記事は飛ばして番号ごとに数え、ほかの記事は入る。"""
    body = ('<rss version="2.0"><channel>'
            "<item><title>ok one</title><guid>g1</guid></item>"
            "<item><title>   </title><guid>g2</guid></item>"
            "<item><title>&lt;b&gt;&lt;/b&gt;</title><guid>g3</guid></item>"
            "<item><title>no guid no link</title></item>"
            "<item><title>dup</title><guid>g1</guid></item>"
            "<item><title>ok two</title><link>https://news.example.com/b</link></item>"
            "</channel></rss>").encode()
    res = parse_feed(src(format="rss2"), body, WATCH, NOW)
    assert [e.title for e in res.entries] == ["ok one", "ok two"]
    assert res.invalid == {"E-ITEM-TITLE": 2, "E-ITEM-GUID": 1, "E-ITEM-DUP": 1}
    kev = {"vulnerabilities": [
        "not-an-object",
        {"cveID": 123},
        {"cveID": "", "vulnerabilityName": "x"},
        {"cveID": "CVE-2026-90003", "vendorProject": "V", "product": "P", "vulnerabilityName": "",
         "dateAdded": "2026-11-19"},
        {"cveID": "CVE-2026-90004", "vendorProject": "V", "product": "P", "vulnerabilityName": "N",
         "dateAdded": "2026-11-19"},
    ]}
    res = parse_feed(src(kind="vuln", format="kev-json", filter="kev"), json.dumps(kev).encode(), WATCH, NOW)
    assert [e.cve_ids for e in res.entries] == [["CVE-2026-90004"]]
    assert res.invalid == {"E-ITEM-SHAPE": 2, "E-ITEM-GUID": 1, "E-ITEM-TITLE": 1}
    # 脆弱性でない取得先に KEV を設定したら、kind に合わない
    res = parse_feed(src(kind="outage", format="kev-json", filter="kev"), json.dumps(kev).encode(), WATCH, NOW)
    assert res.entries == [] and res.invalid["E-ITEM-KIND"] == 2


# ---- TST-FEED-21:取得先ごとの語(source-match。K-036) ----
def test_tst_feed_21_source_match_filter() -> None:
    pf = feedparse.passes_filter
    match = ("critical", "kerberos")
    # 題名か本文に取得先の語があれば入れる(大文字・小文字は区別しない)
    assert pf("source-match", "Windows KERBEROS Elevation of Privilege", "", None, WATCH, match)
    assert pf("source-match", "x", "Severity: Critical", None, WATCH, match)
    # 取得先の語が無ければ、watch_products に当たっても、cvss が高くても入れない
    assert not pf("source-match", WATCH[0] + " update", "", Decimal("9.8"), WATCH, match)
    # match が空なら何も入れない(設定の検査で起きないが、念のため全件を通さない)
    assert not pf("source-match", "Critical", "", None, WATCH, ())
    # 既存の filter は match を見ない
    assert not pf("watch-products", "Critical", "", None, WATCH, match)


def test_tst_feed_21_parse_feed_passes_source_match() -> None:
    # parse_feed が取得先の match を filter に渡すこと(渡し忘れると全部外れる)
    body = (b'<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>'
            b'<item><title>Windows Kerberos Elevation of Privilege</title><link>https://example.com/a</link>'
            b'<guid>a</guid><pubDate>Wed, 02 Dec 2026 00:00:00 GMT</pubDate><description>d</description></item>'
            b'<item><title>Example Viewer update</title><link>https://example.com/b</link>'
            b'<guid>b</guid><pubDate>Wed, 02 Dec 2026 00:00:00 GMT</pubDate><description>d</description></item>'
            b'</channel></rss>')
    s = src(kind="vuln", format="rss2", filter="source-match", match=("kerberos",))
    res = parse_feed(s, body, WATCH, NOW)
    assert [e.title for e in res.entries] == ["Windows Kerberos Elevation of Privilege"]
    assert res.filtered == 1


# ---- TST-FEED-24:2段の一覧(watch-tiers。K-065、依頼 18-5) ----
def test_tst_feed_24_watch_tiers_filter() -> None:
    pf = feedparse.passes_filter
    tiers = (WatchTier(min_cvss=Decimal("7.0"), words=("examplehttpd",)),
             WatchTier(min_cvss=Decimal("9.0"), words=("examplekernel",)))
    # 段1(watch_products)は cvss を問わない(読めない null も入れる)
    assert pf("watch-tiers", "架空製品 ExampleGuard の脆弱性", "", Decimal("4.3"), WATCH, (), tiers)
    assert pf("watch-tiers", "架空製品 ExampleGuard の脆弱性", "", None, WATCH, (), tiers)
    # 段2は語に当たり、かつ cvss がその段の値以上のときだけ(ちょうどの値は入れる。大文字・小文字は区別しない)
    assert pf("watch-tiers", "ExampleHTTPD の脆弱性", "", Decimal("7.0"), WATCH, (), tiers)
    assert not pf("watch-tiers", "ExampleHTTPD の脆弱性", "", Decimal("6.9"), WATCH, (), tiers)
    assert pf("watch-tiers", "x", "本文に examplekernel とある", Decimal("9.8"), WATCH, (), tiers)
    assert not pf("watch-tiers", "ExampleKernel の脆弱性", "", Decimal("8.8"), WATCH, (), tiers)
    # 段2で cvss が読めない記事は入れない
    assert not pf("watch-tiers", "ExampleHTTPD の脆弱性", "", None, WATCH, (), tiers)
    # どの一覧にも無い製品は、cvss が 10.0 でも入れない(今の watch-products-or-cvss9 との違い)
    assert not pf("watch-tiers", "架空のペット用カメラの脆弱性", "", Decimal("10.0"), WATCH, (), tiers)
    assert pf("watch-products-or-cvss9", "架空のペット用カメラの脆弱性", "", Decimal("10.0"), WATCH, (), tiers)
    # 段が無いときは watch-products と同じ
    assert not pf("watch-tiers", "ExampleHTTPD の脆弱性", "", Decimal("9.8"), WATCH, (), ())
    # 既存の filter は tiers を見ない
    assert not pf("watch-products", "ExampleHTTPD の脆弱性", "", Decimal("9.8"), WATCH, (), tiers)


def test_tst_feed_24_parse_feed_passes_tiers() -> None:
    # parse_feed が tiers を filter に渡すこと。jvn.rdf の2件:ExampleGuard(9.8)・SampleKit(5.3)
    s = src(id="jvn-new", kind="vuln", format="rss1", lang="ja", translate="none", filter="watch-tiers",
            vendor="JVN", product="JVN iPedia")
    tiers = (WatchTier(min_cvss=Decimal("5.0"), words=("samplekit",)),)
    res = parse_feed(s, data("jvn.rdf"), ("exampleguard",), NOW, tiers)
    assert len(res.entries) == 2 and res.filtered == 0
    res = parse_feed(s, data("jvn.rdf"), ("exampleguard",), NOW,
                     (WatchTier(min_cvss=Decimal("6.0"), words=("samplekit",)),))
    assert [e.cvss for e in res.entries] == [Decimal("9.8")] and res.filtered == 1
    # tiers を渡さなければ段2は無い(既存の呼び方は変わらない)
    res = parse_feed(s, data("jvn.rdf"), ("exampleguard",), NOW)
    assert len(res.entries) == 1 and res.filtered == 1
