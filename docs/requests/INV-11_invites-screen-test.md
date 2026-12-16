# 招待の画面(InvitesScreen)の試験の穴を埋める(Codex 向け)

## 目的
`src/screens/account/InvitesScreen.tsx`(オーナーだけの招待の画面)は、自動テストで通っている行が 61% しかない(2026-12-16 に vitest の coverage で測った)。この画面の失敗・確認・取り消しの分岐に試験を足し、壊れたときに気づけるようにする。リスクは低(試験のファイルだけ)。

## 今ある試験(重ねない・壊さない)
- `src/App.invite.test.tsx` の「オーナーの招待の画面」(TST-INV-11:作成・QR・コピー・一覧・取り消し、知人には出さない)
- `src/data/invitesRows.test.ts`(一覧の行の形の検査)

## 足してほしい試験(例。網羅の穴を見て、足りないものを選ぶ)
新しいファイル `src/screens/account/InvitesScreen.test.tsx` に、`InvitesScreen` を直接描画する試験を書く。`invites` は `InvitesApi` の形の偽物を試験の中で作る(本物の Supabase は使わない)。
1. 読み込みの失敗:`list()` か `members()` が失敗すると、一覧が空になり、失敗の文が出る。`42501` を含む失敗のときは「認証アプリを登録し…」の文になる
2. 作成の失敗:作成が失敗すると失敗の文が出て、QR は出ない。メモは 40 文字まで
3. コピー:`navigator.clipboard` が無い・失敗するときは「コピーできませんでした…」。成功するとボタンの文字が変わり、3 秒後に戻る(偽のタイマーで確かめる)
4. 取り消し:`window.confirm` で「いいえ」なら `revoke` を呼ばない。`revoke` が false を返すと「この招待はもう取り消せません。」、失敗すると失敗の文
5. 外す:`window.confirm` で「いいえ」なら `remove` を呼ばない。true/false/失敗のそれぞれの文
6. 処理中(busy)のあいだはボタンが押せない
7. `shortTime`:日本時間の表示と、壊れた日時で空の文字
各試験の名前の頭に、関係する試験の ID を書く(画面の試験は `TST-INV-11`)。

## 守ること
- 変えてよいのは、新しい試験のファイル `src/screens/account/InvitesScreen.test.tsx` だけ。既存の試験も変えない
- アプリ本体に不具合を見つけたら、直さずに PR の本文に「見つけた不具合と直し方の案」として書く
- `.github/`、`package.json`・`package-lock.json`(依存の追加・更新)、vitest・ESLint の設定は触らない
- 試験のデータは架空にする。本物のメールアドレス・招待コード・鍵は書かない
- 招待のコード(作成で返るもの)をログや snapshot に出さない
- `it.skip`・`retry`・待ち時間を長くするだけの書き方はしない。`any` は使わない
- `main` に直接 push しない

## 確かめること(CI と同じ手順。Node は `.nvmrc` の版)
1. `npm ci --ignore-scripts`
2. `npx --no-install tsc --noEmit`
3. `npm run lint`
4. `npm test -- --run`
5. `npm run build`
できれば、網羅の前後の数字(InvitesScreen.tsx の行の割合)も測って PR に書く。coverage の道具が入っていなければ測らなくてよい(依存に足さない)。

## 最後にすること
- 新しいブランチの PR にする。題は日本語で「招待の画面の試験を足す(REQ-F-01。TST-INV-11)」
- PR の本文に「何をしたか/なぜ/危ない点/試験の結果」を日本語で書き、最後の行に `実装:Codex` と書く
- ネットワークが無く試験を回せなかったときは、その旨と回せなかった手順を PR の本文に書く
