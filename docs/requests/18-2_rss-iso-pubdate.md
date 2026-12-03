# 依頼 18-2:RSS 2.0 の pubDate が ISO 8601 の発表元の公開日を読む(K-079、詳細設計 3.5)

**状態:承認済み(2026-12-02、日本時間。オーナーが、K-036 のテーマの設計の変更の承認を設計のチャットに任せた。この委任はこの依頼に書いた設計の変更だけのもので、ほかの操作の許可ではない)。設計の変更は 03_詳細設計書.md の 3.5・3.11(TST-FEED-22)と 07_試験仕様書.md の対応表に写した。**

## 目的
Palo Alto の PSIRT の RSS(K-036 の段 A-1 の paloalto-psirt)は、pubDate を RFC 822 ではなく ISO 8601(`2026-12-01T22:30:00.000Z`)で書く。今の rss2 の解析は RFC 822 だけを読むので、公開日が null になり、max_age_days(14 日)より古い記事を外せない。12-02 の A-1 の dry_run では 25 件すべて(10 月の分を含む)が「追加」になった。公開日が null の記事は日付も出ない。

## 設計の変更(03_詳細設計書.md の 3.5 の表)
| format | published_at |
|---|---|
| rss2 | pubDate(RFC 822。email.utils。読めなければ、時刻と時差のある ISO 8601 だけを読む。日付だけ・時差なしは読まない) |

- 日付だけ(`2026-11-20`)は今までどおり null(TST-FEED-06 の期待値を変えない)
- 時差の無い ISO 8601 は、どの時刻か決められないので null
- 未来の日時(今より 1 日を超えて先)は今までどおり null

### 試験
| ID | 内容 | 方法 |
|---|---|---|
| TST-FEED-22 | rss2 の pubDate が ISO 8601(時刻と時差つき)なら公開日として読み、max_age_days より古い記事を外せる。日付だけ・時差なし・読めない文字は null のまま | pytest |

## 変えるファイル
- 変える:`sync/nodal_sync/feedparse.py`(`parse_rfc822` の読めないときの分岐と、正規表現 `ISO_DATETIME_RE`)、`sync/tests/test_feed_parse.py`(TST-FEED-06 の表に3行と、その直後に試験を2つ)
- この依頼文 `docs/requests/18-2_rss-iso-pubdate.md`
- 変えないもの:ほかのファイル。既存の試験の期待値

## 作り方
参考の差分 `18-2_rss-iso-pubdate.diff`(netacho-infra の drafts/requests/)のとおりに作る。違う作り方が要るときは、作らずに止まって報告する。
- 差分は netacho-app の main(5d42247)にも、依頼 18-1 のブランチ(b3a6531)の上にも、そのまま当たる(12-02 に確かめた。試験の追加の場所を 18-1 と分けてある)

## 試験(設計のチャットで 12-02 に確かめた結果)
- main の上:`cd sync && python -m pytest` で 454 件合格(153 件は psycopg が無いため飛ばした)。18-1 の上:469 件合格
- `mypy --strict nodal_sync/feedparse.py`:問題なし
- 12-02 に pr-reviewer で事前にレビューした:重大 0、中 0。軽の試験の追加2件は差分に入れた。Python の版(Z を読むのは 3.11 から)は、feed.yml が 3.12 なので問題ない

## 確かめること(ジョブ)
1. `cd sync && python -m pytest`(pytest が無ければ、無いことと代わりに使ったものを報告に書く)
2. 差分を `.tmp/review.diff` に保存し、変わったのが上のファイルだけであること
3. 同期のコード(sync/)なので、pr-reviewer にレビューさせる

## 報告
- 変えた行ごとに、何をしているかと、なぜ安全か
- 試験と pr-reviewer の結果
- テストが保証していないこと(少なくとも:Palo Alto 以外の発表元が別の形の日付を書く場合)
- PR の本文を `<!-- pr-body -->` と `<!-- /pr-body -->` の間に書く。題は「RSS 2.0 の pubDate が ISO 8601 の発表元の公開日を読む(K-079、依頼 18-2)」

## マージの後
- netacho-sync の app-ref を、18-1 と 18-2 の両方が入った main の SHA にする(設定手順書 4-4)
- そのあと A-1(netacho-sync の PR #1)を本番で有効にする(12-04 の K-065 の判定の後)
