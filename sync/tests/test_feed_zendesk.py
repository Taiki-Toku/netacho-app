"""TST-FEED-23:Zendesk の Help Center の記事の一覧(format zendesk-json。K-078)。"""

from __future__ import annotations

import datetime as dt
import json
from typing import Any

from nodal_sync import feedhttp
from nodal_sync.feedconfig import parse_feed_config
from nodal_sync.feedparse import entry_id, parse_feed
from test_feed_config import cfg_with
from test_feed_parse import NOW, WATCH, src

UTC = dt.timezone.utc


def article(**over: Any) -> dict[str, Any]:
    a: dict[str, Any] = {
        "id": 900000000000001,
        "title": "9.9.0 RC Example Agent: Sample Feature",
        "html_url": "https://support.example.com/hc/en-us/articles/900000000000001-9-9-0-RC",
        "body": "<p>New: <strong>Policy Templates</strong></p><script>x()</script>",
        "created_at": "2026-11-18T06:45:19Z",
        "updated_at": "2026-11-19T11:59:32Z",
        "draft": False,
    }
    a.update(over)
    return a


def body_of(*articles: Any, **top: Any) -> bytes:
    obj: dict[str, Any] = {"count": len(articles), "page": 1, "articles": list(articles)}
    obj.update(top)
    return json.dumps(obj).encode()


def zsrc() -> Any:
    return src(id="example-agent-releases", kind="release", vendor="Example", product="ExampleAgent",
               format="zendesk-json", url="https://support.example.com/api/v2/help_center/en-us/sections/1/articles.json",
               filter="all")


def test_tst_feed_23_config_accepts_zendesk_json() -> None:
    c = parse_feed_config(cfg_with(format="zendesk-json", kind="release"))
    assert c.sources[0].format == "zendesk-json"
    assert feedhttp.ACCEPT["zendesk-json"] == "application/json"


def test_tst_feed_23_reads_articles() -> None:
    res = parse_feed(zsrc(), body_of(article()), WATCH, NOW)
    assert res.error is None and len(res.entries) == 1
    e = res.entries[0]
    assert e.id == entry_id("example-agent-releases", "900000000000001")
    assert e.title == "9.9.0 RC Example Agent: Sample Feature"
    assert e.url == "https://support.example.com/hc/en-us/articles/900000000000001-9-9-0-RC"
    # 本文の HTML はタグを除いた文字だけ(script の中身も残さない)
    assert "<" not in e.summary and "Policy Templates" in e.summary and "x()" not in e.summary
    assert e.published_at == dt.datetime(2026, 11, 18, 6, 45, 19, tzinfo=UTC)
    assert (e.vendor, e.product, e.cve_ids, e.exploited) == ("Example", "ExampleAgent", [], False)


def test_tst_feed_23_bad_items_are_counted() -> None:
    res = parse_feed(zsrc(), body_of(
        "not an object",
        article(id="123"),             # 文字列の id
        article(id=True),              # 真偽値
        article(id=-5),                # 負の数
        article(id=7, title=123),      # 題が文字列でない
        article(id=10, title=0),       # 偽になる文字列以外の値も形の違い
        article(id=11, body=[]),       # 同上
        article(id=12, html_url=False),  # 同上
        article(id=10**20),            # 21 桁
        article(id=1.0),               # 小数
        article(id=8, title=""),       # 題が空
        article(id=9, html_url="http://support.example.com/a"),  # https でない URL は null(記事は残す)
        article(id=9),                 # 同じ id
    ), WATCH, NOW)
    assert res.invalid["E-ITEM-SHAPE"] == 5
    assert res.invalid["E-ITEM-GUID"] == 5
    assert res.invalid["E-ITEM-TITLE"] == 1
    assert res.invalid["E-ITEM-DUP"] == 1
    assert [e.url for e in res.entries] == [None]


def test_tst_feed_23_whole_file_errors() -> None:
    assert parse_feed(zsrc(), b"{not json", WATCH, NOW).error == "E-PARSE-JSON"
    assert parse_feed(zsrc(), b'{"a":1,"a":2}', WATCH, NOW).error == "E-PARSE-JSON"   # 同じキー
    assert parse_feed(zsrc(), json.dumps({"articles": {}}).encode(), WATCH, NOW).error == "E-PARSE-SHAPE"
    assert parse_feed(zsrc(), json.dumps([]).encode(), WATCH, NOW).error == "E-PARSE-SHAPE"


def test_tst_feed_23_dates() -> None:
    # 読めない日付・未来の日付は null(記事は残す。並びは first_seen_at)
    res = parse_feed(zsrc(), body_of(article(id=1, created_at="yesterday"),
                                     article(id=2, created_at="2099-01-01T00:00:00Z"),
                                     article(id=3, created_at=None)), WATCH, NOW)
    assert [e.published_at for e in res.entries] == [None, None, None]


def test_tst_feed_23_lengths_urls_and_drafts() -> None:
    res = parse_feed(zsrc(), body_of(
        article(id=1, title="T" * 600, body="<p>" + "B" * 3000 + "</p>"),
        article(id=2, html_url=None),
        article(id=3, html_url="javascript:alert(1)"),
        article(id=4, draft=True),                       # 下書きは入れない(数えない)
        article(id=5, body="<p>&lt;script&gt;x&lt;/script&gt; text</p>"),
    ), WATCH, NOW)
    by_title = {e.id: e for e in res.entries}
    first = by_title[entry_id("example-agent-releases", "1")]
    assert len(first.title) == 500 and len(first.summary) == 2000
    assert by_title[entry_id("example-agent-releases", "2")].url is None
    assert by_title[entry_id("example-agent-releases", "3")].url is None
    assert entry_id("example-agent-releases", "4") not in by_title
    assert "<" not in by_title[entry_id("example-agent-releases", "5")].summary
    assert sum(res.invalid.values()) == 0
