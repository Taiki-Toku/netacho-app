# 依頼 18-5:JVN を2段の一覧で絞る filter(watch-tiers。K-065、詳細設計 3.3・3.5)

**状態:承認済み(2026-12-04、日本時間。オーナーが C 案「2段の一覧+どちらにも当たらない製品は入れない」を了承し、K-036 のテーマの設計の変更の承認を設計のチャットに任せた。この委任はこの依頼に書いた設計の変更だけのもので、ほかの操作の許可ではない)。設計の変更は 03_詳細設計書.md v0.17(3.3・3.5・3.11)と 07_試験仕様書.md v0.5 に写した。**

## 目的
JVN の新着が 1日 37〜48 件になり、macOS・家庭用の機器・特定の業種のソフトも「CVSS 9.0 以上」で入っている(K-065)。オーナーの方針は「実務に合った製品と、その上で動く基盤(PHP・nginx など)」。そこで filter `watch-tiers` を足す。
- 段1:watch_products に当たれば cvss を問わず入れる(今の担当・主要製品)
- 段2:設定の一番上の `watch_tiers` の段ごとに、語に当たり、かつ cvss がその段の min_cvss 以上なら入れる(基盤・ミドルウェア)
- どちらにも当たらない記事は、cvss が高くても入れない(悪用されたものは CISA KEV の取得先から入る)

## 触るファイル(この5つだけ)
- `sync/nodal_sync/feedconfig.py`:`watch_tiers`(省略可の一番上のキー)、`WatchTier`、`FILTERS` に `watch-tiers`、誤りは `E-FEED-CONFIG-TIERS`
- `sync/nodal_sync/feedparse.py`:`passes_filter` と `parse_feed` に `tiers` の引数(既定は空。既存の呼び方は変わらない)
- `sync/nodal_sync/__main__.py`:`parse_feed` に `cfg.watch_tiers` を渡す、誤りの文
- `sync/tests/test_feed_config.py`・`sync/tests/test_feed_parse.py`:TST-FEED-24

参考の差分:netacho-infra の `drafts/requests/18-5_watch-tiers.diff`(netacho-app main a572eb7 に当たる。チャットの Python 3.12 で sync の pytest 497 件合格・153 件は飛ばし、mypy --strict の誤りは差分の前と同じ 17 件で、この5つのファイルには無い)。**書き換えずにそのまま当てる。** 当たらないときは、当てずに止まって報告する。

## 試験と合格の条件
- `cd sync && python -m pytest -q` で失敗 0(pytest が無ければ、今までの依頼と同じ簡易の実行器で test_feed_config.py・test_feed_parse.py を回す)
- 変わったのが上の5つのファイルと、この依頼文だけであること(`git diff --stat main`)
- 同期のコード(sync/)なので pr-reviewer を付ける。重大は直して再レビュー、中は直すか理由を PR に書く

## テストが保証していないこと(報告に入れる)
- 本物の JVN の題名・本文で、語が狙いどおりに当たるか(netacho-sync の設定を watch-tiers にして dry_run で件数を比べる。依頼の後、設計のチャットが行う)
- mypy と本物の pytest の結果(CI で確かめる)

## この後(依頼の外。設計のチャットとオーナー)
1. マージ → app-ref を上げる PR(設計のチャットが内蔵ブラウザで作る。オーナーはマージだけ)
2. netacho-sync の feed_sources.json:jvn-new の filter を `watch-tiers` に、`watch_tiers` を足す → dry_run で今の件数と比べる → マージ
- 追記(2026-12-04):pr-reviewer の中の指摘を直した。filter が watch-tiers の取得先があるのに watch_tiers が無い設定は E-FEED-CONFIG-TIERS(設計のチャットが承認)。
