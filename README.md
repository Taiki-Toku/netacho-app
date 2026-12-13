# netacho-app

NODAL は、毎朝の AI ニュースと公式情報を読むための PWA。

- 開発のルール:`CLAUDE.md`
- 初期の試作の依頼書:`docs/beta_brief.md`
- 見本のデータ(架空):`fixtures/`
- 本物のデータはリポジトリに入れない
- 設計判断の記録:`docs/adr/`
- デザインの仕様:`docs/design_spec.md`。見本(動く試作):`docs/design_reference/nodal-prototype.html`(ブラウザーで開く)
- データの同期と公式フィードの取り込み:[`sync/README.md`](sync/README.md)

## 開発

Node の版は `.nvmrc` のとおり。

- 見本で画面を確認する場合は、Supabase の環境変数を設定せず、`local-data/` がない状態で開発サーバーを起動する
- Supabase に接続する場合は、`VITE_SUPABASE_URL` と `VITE_SUPABASE_PUBLISHABLE_KEY` の両方を設定する

```sh
npm ci --ignore-scripts  # 依存パッケージを入れる(CI と同じ)
npm run dev         # 開発サーバー
npm run typecheck   # 型チェック
npm run lint        # ESLint
npm test -- --run   # 試験(Vitest)
npm run build       # 型チェック + ビルド(dist/) + 成果物の検査
node scripts/make-icons.mjs  # ロゴ(public/logo/nodal-icon.svg)から favicon と PWA のアイコンを作り直す
```
