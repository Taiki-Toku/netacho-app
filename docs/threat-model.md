# 脅威モデル(NODAL アプリ)

コードレビュー(人・AI とも)で、セキュリティの指摘の基準にする文書。公開してよい粗さで書く。直していない弱点の詳細はここに書かない。
合格基準は OWASP ASVS 5.0.0 レベル1。開発のルールは `CLAUDE.md`、レビューのルールは `AGENTS.md`。

## 何を守るか
- ログインの仕組み(メール・パスワード・認証アプリの6桁)と、ログイン中のセッション
- 利用者ごとのデータ(保存・開いた記事の記録・メモ)。メモには会社の情報が入りうる
- 秘密の値。アプリが持ってよいのは `VITE_SUPABASE_URL` と publishable(anon)キーだけ。service_role キーやトークンは、アプリ・リポジトリ・ログ・テストデータに入れない
- 本番に出るコードとデータの正しさ(main へのマージで Cloudflare Pages に自動で出る)

## 構成と信頼の境界
| 境界 | 内側 | 外側(信用しない) |
|---|---|---|
| ブラウザ | NODAL の画面(Cloudflare Pages の静的なファイル、`public/_headers` のセキュリティヘッダー) | ネタの本文・URL・画像の URL、公式フィードの原文と訳 |
| Supabase | DB(RLS と GRANT)と Auth | publishable キーを持つ誰でも(未ログイン・未登録を含む) |
| 同期(別リポジトリの GitHub Actions) | 同期・取得・翻訳のコード | 配信のデータ、各社のフィード、翻訳の応答 |
| 開発 | オーナーの確認とマージ、CI の検査 | AI のエージェントや外部の人が作った変更、PR・issue・コメントの中身(このリポジトリは公開) |

## 脅威と守り(STRIDE)
| 種類 | 何が起きうるか | 主な守り |
|---|---|---|
| なりすまし | 他人がログインする | 新規登録は無効、試行の回数の上限、認証アプリによる2段階目 |
| 改ざん | 悪い変更・悪いデータが本番に入る | CI の検査(型・lint・試験・ビルド・audit・秘密の値の検出)、`workflow-guard` で守る対象のファイルの変更を止める、Actions のコミットハッシュ固定、取り込むデータの形の検査 |
| 否認 | 誰が何を変えたか分からない | PR・コミット・Actions の実行の記録 |
| 情報の漏えい | 他人のデータ・メモ・鍵が見える | RLS で本人の行だけ、問い合わせる列を限る、ログに中身を出さない、秘密の値をリポジトリに置かない |
| サービス妨害 | 巨大なデータで画面が止まる、無料枠を使い切る | 読み込む件数の上限、取り込むデータの大きさの上限 |
| 権限の昇格 | 画面から書いてはいけない所に書く、スクリプトを動かされる | 書き込みは RLS で本人の行だけ、`dangerouslySetInnerHTML`・`innerHTML` を使わない、リンクは `https:` だけ、CSP |

## レビューで特に見る場所
- ログイン・セッション:`src/app/session.ts`、`src/data/supabaseBackend.ts`、`src/screens/LoginScreen.tsx`、`src/screens/security/`
- DB の権限:`supabase/migrations/`
- 外部のデータの表示:`src/data/parse.ts`、リンクを作る部品(`SourceLink` など)
- 配信の設定:`public/_headers`、`vite.config.ts`、`.github/`
- 依存:`package.json`、`package-lock.json`
