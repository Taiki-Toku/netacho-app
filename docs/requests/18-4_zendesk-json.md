# 依頼 18-4:公式フィードに Zendesk の記事の一覧(zendesk-json)を足す(K-078、詳細設計 3.5)

**状態:承認済み(2026-12-03、日本時間。オーナーが、K-036 のテーマの設計の変更の承認を設計のチャットに任せた。この委任はこの依頼に書いた設計の変更だけのもので、ほかの操作の許可ではない)。設計の変更は 03_詳細設計書.md の 3.5(読み方の表)・3.11(TST-FEED-23)と 07_試験仕様書.md の対応表に写した。**

## 目的
最優先3製品の1つ Heimdal のリリースノートを取得先にする(K-036 の「3製品の見落としを無くす」)。
- リリースノートは Zendesk の Help Center にあり、RSS・Atom は無い。記事の一覧の API(`/api/v2/help_center/en-us/sections/<id>/articles.json`)はログインなしで読める(12-03 に内蔵ブラウザで確かめた。Windows の節は 83 件、月に1本ほど)
- 今の読み方(rss2・atom・rss1・kev-json)では読めないので、format `zendesk-json` を足す

## 設計の変更(03_詳細設計書.md の 3.5 の表に1行)
| format | 1件 | guid | title | url | summary | published_at |
|---|---|---|---|---|---|---|
| zendesk-json | articles[] | id(1〜20 桁の数字。真偽値・文字列・負の数は E-ITEM-GUID) | title | html_url | body(HTML。ほかの形と同じく文字だけにする) | created_at(ISO 8601) |
- 設定の format に zendesk-json を足す。Accept は application/json
- 応答の全体:JSON が読めない・同じキーがある → E-PARSE-JSON、articles が配列でない → E-PARSE-SHAPE(kev-json と同じ扱い)
- 記事ごと:オブジェクトでない・title などが文字列でない → E-ITEM-SHAPE(数えて飛ばす)

### 試験
| ID | 内容 | 方法 |
|---|---|---|
| TST-FEED-23 | zendesk-json:articles[] の見本が表のとおりの値になる(本文はタグを除く、https 以外の URL は null)。形の違う記事・id の型の違い・同じ id は数えて飛ばす。JSON が読めない・重複キー・articles が配列でないときは取得先ごと E-PARSE-JSON・E-PARSE-SHAPE | pytest |

## 変えるファイル
- 変える:`sync/nodal_sync/feedconfig.py`(FORMATS)、`sync/nodal_sync/feedhttp.py`(ACCEPT)、`sync/nodal_sync/feedparse.py`(`_read_zendesk` と、parse_feed の分かれ道・JSON の誤りの番号)
- 足す:`sync/tests/test_feed_zendesk.py`(見本の id・題は架空)(18-1・18-2 と試験ファイルがぶつからないよう、新しいファイルにした)
- この依頼文 `docs/requests/18-4_zendesk-json.md`
- 変えないもの:ほかのファイル。DB(release の記事は CVE でまとめる処理に入らない)。既存の試験の期待値

## 作り方
参考の差分 `18-4_zendesk-json.diff`(netacho-infra の drafts/requests/)のとおりに作る。違う作り方が要るときは、作らずに止まって報告する。
- 18-1・18-2・18-3 と同じファイル(feedconfig.py・feedparse.py)に触るが、行は重ならない。12-03 に、4つを別々のブランチにして順にマージし、ぶつからないこと・試験 477 件が通ることを確かめた。`git apply` が 18-1 の上で文脈の違いで当たらないときは、main から作れば良い(マージは git がする)

## 試験(設計のチャットで 12-03 に確かめた結果)
- main の上:`cd sync && python -m pytest` で 455 件合格(153 件は psycopg が無いため飛ばした)。`mypy --strict nodal_sync/feedparse.py nodal_sync/feedconfig.py`:問題なし
- 12-03 に pr-reviewer で事前にレビューした:重大 0。中 2 のうち①は、レビューの途中で作業ツリーを切り替えたための見え方の違い(合わせたブランチで source-match の分岐と試験があることを確かめた)、②の並び順は取得先の URL に sort_by=created_at&sort_order=desc を付けてある。軽のうち、型の検査を「null か文字列」に、試験の追加(長さ・URL・id の21桁と小数・偽になる値・下書き・本文の &lt;script&gt;)、見本を架空の値に、E_ITEM_SHAPE の説明、下書き(draft: true)を入れない、を差分に入れた。直していない軽:本文の文字参照を2回戻す既存の clean_text の動き(表示は React の文字なので害は無い)/html_url のホストを限らない(rss2 と同じ扱い)/Python 3.11 以上が要る(feed.yml は 3.12)
- 4つ(18-1〜18-4)を順にマージして 478 件合格
- 本物の Heimdal の API の応答の形(本文が途中で切れた HTML を含む)で、記事が1件読め、本文が文字だけになり、公開日が入ることを確かめた

## 確かめること(ジョブ)
1. `cd sync && python -m pytest`(pytest が無ければ、無いことと代わりに使ったものを報告に書く)
2. 差分を `.tmp/review.diff` に保存し、変わったのが上のファイルだけであること
3. 同期のコード(外から来た JSON を読む)なので、pr-reviewer にレビューさせる

## 報告
- 変えた行ごとに、何をしているかと、なぜ安全か
- 試験と pr-reviewer の結果
- テストが保証していないこと(少なくとも:本物の API が形を変えたとき/1ページ(既定 30 件)より多く一度に増えたとき)
- PR の本文を `<!-- pr-body -->` と `<!-- /pr-body -->` の間に書く。題は「公式フィードに Zendesk の記事の一覧を足す(K-078、依頼 18-4)」

## マージの後
- netacho-sync の app-ref を新しい main の SHA にする(18-1〜18-3 と一緒でよい)
- 取得先の候補 `heimdal-windows-releases`(drafts/netacho-sync/config/feed_sources.k036_candidates.json。enabled: false、max_age_days 30)を段 A に入れ、dry_run で確かめる
