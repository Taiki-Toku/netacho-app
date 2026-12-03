# 依頼 18-1:取得先ごとの語で絞る filter(source-match。K-036、詳細設計 3.3・3.5)

**状態:承認済み(2026-12-02、日本時間。オーナーが、K-036 のテーマの設計の変更の承認を設計のチャットに任せた。この委任はこの依頼に書いた設計の変更だけのもので、ほかの操作の許可ではない)。設計の変更は 03_詳細設計書.md v0.16(3.3・3.5・3.11)、02_基本設計書.md v1.10(4.2)、07_試験仕様書.md v0.4 に写した。VM が止まっているので、ジョブは VM が戻ってから流す(下の「ジョブで流すとき」)。**

## 目的
K-036(製品の取得先を足す)の段 B(大きな版・重大なものだけ入れる取得先)を作れるようにする。今の filter では作れない(drafts/netacho-sync/K-036_取得先の下調べ.md の 4):
- watch_products は全取得先で共通なので、発表元自身のフィード(Cisco・RHEL・Ubuntu など)は全件通るか、ほぼ全部落ちる
- CVSS で絞れるのは JVN(rss1)だけ。rss2・atom の記事は CVSS を読まない

そこで、取得先ごとに語(match)を持ち、その語が題名か本文にある記事だけを入れる filter `source-match` を足す。

## 設計の変更(承認済み。03_詳細設計書.md v0.16 に写した)
### 3.3 設定の表に1行足す
| 項目 | 決まり |
|---|---|
| match | 省略可。filter が source-match のときは必須で、それ以外の filter のときは置けない(置き忘れ・置き残しを設定の誤りにするため)。文字列の配列で 1〜30 個、1つ 3〜60 字(前後の空白を除いて数える)。制御文字は不可(watch_products と同じ)。大文字・小文字は区別しない。誤りは E-FEED-CONFIG-MATCH |
- filter の値に source-match を足す

### 3.5 filter の表に1行足す
| filter | 入れる記事 |
|---|---|
| source-match | title か summary に、その取得先の match のどれかを含む。watch_products と cvss は見ない |

### 試験(07_試験仕様書.md と 03 の 3.9 に1行足す)
| ID | 内容 | 方法 |
|---|---|---|
| TST-FEED-21 | source-match:match の語があれば入れ、無ければ watch_products に当たっても cvss が高くても入れない。parse_feed が取得先の match を渡す。match の形の決まり(数・長さ・型・制御文字・source-match 以外に置けない。境目の 30 個・3 字・60 字は通る)が設定の誤りになる | pytest |

## 変えるファイル
- 変える:`sync/nodal_sync/feedconfig.py`、`sync/nodal_sync/feedparse.py`、`sync/tests/test_feed_config.py`、`sync/tests/test_feed_parse.py`、`sync/README.md`(設定の説明に source-match と match を1行。あわせて、保留していた `--expected-head` の説明の抜け(K-068 の後に README を直していなかった件)を直す)
- この依頼文 `docs/requests/18-1_source-match.md`
- 変えないもの:`requirements*.txt`、`supabase/migrations/`、`.github/`、`src/`、ほかの sync のコード。既存の試験の期待値は変えない(足すだけ)

## 作り方
参考の差分 `18-1_source-match.diff`(netacho-infra の drafts/requests/。設計のチャットが netacho-app の main で試作し、試験を通したもの)のとおりに作る。差分と違う作り方が要るときは、作らずに止まって報告する。要点:
- feedconfig.py:OPTIONAL_KEYS に match、FILTERS に source-match、MAX_MATCH = 30、`_parse_match`、Source に `match: tuple[str, ...] = ()`(casefold したもの)
- feedparse.py:`passes_filter` に引数 `match`(省略時は空)を足し、source-match のときは match だけで決める。呼ぶ所は `source.match` を渡す
- 新しい依存は足さない

## 試験(設計のチャットで 12-02 に確かめた結果)
- 参考の差分を当てた写しで `cd sync && python -m pytest`:464 件が合格、153 件は psycopg が無いため飛ばした(DB の試験。VM では動く)。足した試験は 15 件(TST-FEED-21)
- 12-02 に pr-reviewer で事前にレビューした:重大 0、中 2(①match の検査に制御文字の検査が無い ②parse_feed が match を渡すことの試験が無い)→ 両方を差分で直した。軽 4 のうち境目・null・空白だけ・watch-products に置いた場合の試験を足した。残りの軽(filter の検査の順が変わり、誤りが複数あるときに出る番号が変わりうる/全角と半角を同じに扱わない(watch_products と同じ)/match の重なりを誤りにしない)は直さない。ジョブの pr-reviewer は、この結果との差だけを見ればよい
- `mypy --strict`(feedconfig.py・feedparse.py):問題なし
- `ruff check --select E,F,W --line-length 120`:1 件(feedparse.py の 172 行の長い行。元からあるもので、この変更では触っていない)

## 確かめること(ジョブ)
1. `cd sync && python -m pytest`(この VM で動かせない試験は、飛ばした数を報告に書く)
2. `npm run lint` と `npm run build`
3. `git diff --cached main --output=.tmp/review.diff` で差分を保存し、変わったのが上のファイルだけであること
4. 同期のコード(sync/)なので、pr-reviewer にレビューさせる

## 報告
- 変えた行ごとに、何をしているかと、なぜ安全か(同期のコードのため)
- 試験と pr-reviewer の結果、セキュリティの規約で確かめたこと
- テストが保証していないこと(少なくとも:本物のフィードで語が狙いどおりに当たるか。netacho-sync で enabled を true にした後の1週間の件数で見る)
- PR の本文を `<!-- pr-body -->` と `<!-- /pr-body -->` の間に書く。題は「取得先ごとの語で絞る filter(K-036、依頼 18-1)」

## マージの後(オーナー・設計のチャット)
- netacho-sync の app-ref を新しい SHA にする(設定手順書 4-4 の手順)
- 取得先の候補は `drafts/netacho-sync/config/feed_sources.k036_candidates.json`(26 件。段 B の 10 件が source-match)。**この依頼がマージされるまでは、今のコードが match を設定の誤り(E-FEED-CONFIG-SOURCE-KEYS)にするので、netacho-sync に写さない**
- 入れる順番は K-036 の次のテーマで決める(1回に数個ずつ enabled を true にし、1週間の件数を見る)

## ジョブで流すとき(設計のチャット)
1. netacho-infra の main にこのファイルと .diff が入っていることを確かめる(この PR のマージの後)
2. nodal の道具でジョブを流す。渡す短い英文:

```
Read docs/requests/18-1_source-match.md first and follow it. Before anything else, save the full request text I attach below to docs/requests/18-1_source-match.md in netacho-app (overwrite only if the file is absent or identical; otherwise stop and report). Apply the reference diff 18-1_source-match.diff exactly; if it does not apply cleanly to main, stop and report instead of improvising. Run the checks in "確かめること", have pr-reviewer review .tmp/review.diff, commit once on a claude/ branch, and write the PR body between <!-- pr-body --> and <!-- /pr-body -->.
```
3. 依頼の全文とこの差分を添付する。12-02 の時点で、差分は netacho-app の main(5d42247)にそのまま当たり、pytest 459 件合格・mypy --strict 問題なしを確かめた
