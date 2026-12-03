# 依頼 18-3:つなぐ宛先は IPv4 を先に選ぶ(K-080、詳細設計 2.10)

**状態:承認済み(2026-12-03、日本時間。オーナーが、K-036 のテーマの設計の変更の承認を設計のチャットに任せた。この委任はこの依頼に書いた設計の変更だけのもので、ほかの操作の許可ではない)。設計の変更は 03_詳細設計書.md の 2.10 と 2.14(TST-SYNC-26)に写した。**

## 目的
画像(og:image)が 12-01 の朝から1件も取れていない(netacho-sync の sync の要約で「取れた 0/取れなかった 10〜19」。11-30 までは数件取れていた)。
- 今の作りは、名前解決した宛先をすべて公開のアドレスかどうか確かめた後、**先頭(`addrs[0]`)** につなぐ
- GitHub Actions の実行環境には IPv6 の経路が無い。大手のサイト(AWS・GitHub・Cloudflare の後ろのサイトなど)は名前解決の先頭が IPv6 になることが多く、つながらずに失敗する
- 公式フィードの取得(`feedhttp.py`)も同じ作り。12-02 の dry_run の github-status・claude-status の時間切れの一部も、これの疑いがある【推測】

## 設計の変更(03_詳細設計書.md の 2.10 に1行。3.4 の公式フィードの取得も同じ)
- つなぐ宛先は、確かめた宛先のうち IPv4 を先に選び、IPv4 が無いときだけ先頭(IPv6)を使う。選ぶのは、全部の宛先が公開のアドレスだと確かめた後(今までどおり、1つでも公開でない宛先が混ざればつながない)

### 試験
| ID | 内容 | 方法 |
|---|---|---|
| TST-SYNC-26 | og:image・公式フィードの取得:名前解決の結果が IPv6 から並んでも IPv4 につなぐ。IPv6 だけならそれにつなぐ。公開でない宛先が混ざれば、IPv4 があってもつながない | pytest |

## 変えるファイル
- 変える:`sync/nodal_sync/ogimage.py`(`pick_address` を足し、`Fetcher._fetch` で使う)、`sync/nodal_sync/feedhttp.py`(import と、つなぐ所で `pick_address` を使う)、`sync/tests/test_ogimage.py`、`sync/tests/test_feed_http.py`
- この依頼文 `docs/requests/18-3_ipv4-first.md`
- 変えないもの:ほかのファイル。既存の試験の期待値。宛先の検査(`is_public_ip`)と、検査の順番

## 作り方
参考の差分 `18-3_ipv4-first.diff`(netacho-infra の drafts/requests/)のとおりに作る。違う作り方が要るときは、作らずに止まって報告する。
- 18-1・18-2 とは触るファイルが重ならない(どの順でマージしてもよい)

## 試験(設計のチャットで 12-03 に確かめた結果)
- main の上:`cd sync && python -m pytest` で 452 件合格(153 件は psycopg が無いため飛ばした)
- 12-03 に pr-reviewer で事前にレビューした:重大 0、中 0。軽3件(空のリストは ValueError、IPv4 の見分けを ipaddress で、試験の追加:IPv4 射影・空・feedhttp の公開でない宛先の混在)は差分に入れた
- `mypy --strict nodal_sync/ogimage.py nodal_sync/feedhttp.py`:手元で2件出るが、変更の前の main でも同じ2件が出る(標準ライブラリの型情報の版の差。CI の版で確かめる)

## 確かめること(ジョブ)
1. `cd sync && python -m pytest`(pytest が無ければ、無いことと代わりに使ったものを報告に書く)
2. 差分を `.tmp/review.diff` に保存し、変わったのが上のファイルだけであること
3. SSRF の入口の部品なので、pr-reviewer にレビューさせる

## 報告
- 変えた行ごとに、何をしているかと、なぜ安全か(SSRF の守りが弱くならないこと)
- 試験と pr-reviewer の結果
- テストが保証していないこと(少なくとも:本物の GitHub Actions で画像が取れるか。マージと app-ref の更新の後の sync の要約で見る/IPv6 だけのサイトは、この変更でも取れない)
- PR の本文を `<!-- pr-body -->` と `<!-- /pr-body -->` の間に書く。題は「つなぐ宛先は IPv4 を先に選ぶ(K-080、依頼 18-3)」

## マージの後
- netacho-sync の app-ref を新しい main の SHA にする(18-1・18-2 と一緒でよい)
- 次の sync の要約で「画像:取れた」が増えることを確かめる(JVN の個別ページは 404 のため取れない。K-075)
