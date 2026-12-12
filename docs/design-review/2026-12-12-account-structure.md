# デザイン会議:アカウントのメニュー・Account・Settings の構造と一覧の見せ方(2026-12-12)

Claude と Codex が同じ論点に意見を出し、合意点と相違点をオーナーが決める。対象は app #81・#82・#84 で入った構造。
見るコード:`src/components/AccountMenu.tsx`、`src/screens/account/`、`src/screens/security/`、`src/screens/SettingsScreen.tsx`、`src/screens/FeedScreen.tsx`、`src/components/FilterChips.*`、`src/components/FeedRow.*`。デザインの正本は `docs/design_spec.md`。
前提:オーナー1名が毎日 iPhone(幅 390px 前後)で使う。見慣れた一般的なアプリ(Google・GitHub・Supabase など)の形を参考にする。画面の文言でかっこ書きの補足を多用しない。

## 現在の構造
- 右上のアイコンのメニュー:Signed in as(メール)/Account/Settings/Saved/Weekly digest/Sign out/版
- Account:Profile(メール、ログアウト、保存と記録の削除)と Security(パスワードの再設定、二段階認証)。PC は左に区分、スマホは上にタブ
- Settings:「アカウント」の案内カード(Account へのリンク)と「このアプリについて」だけ

## 論点と Claude の見解
| # | 論点 | Claude の見解 |
|---|---|---|
| 1 | Settings の中身が「Account への案内」と「このアプリについて」だけで、項目として薄い | アプリの設定がまだ無いので、Settings はメニューから外し、「このアプリについて」を About としてメニューの下(版の行)から開く形にする。設定が増えたら戻す |
| 2 | メニューの項目は英語、開いた先の見出しは日本語(Account → プロフィール、Settings → 設定) | どちらかに揃える。オーナーの決定(項目は英語)に合わせ、ページの見出しも英語にするか、見出しの小さな英字(ACCOUNT / PROFILE)だけにして日本語の大見出しと二重にしない |
| 3 | スマホの Account で、戻る・タブ・小見出し(ACCOUNT / PROFILE)・区分の番号(ACCOUNT / 01)が重なり、上の 1/3 が案内で埋まる | 小見出しと区分の番号を外し、タブと見出しだけにする。ジャンルのタブも Account・Settings では出さない |
| 4 | メニューの Saved・Weekly digest が、下のナビ・左の列と重複 | Saved は下のナビにあるので外す。Weekly digest は他から入りにくいので残す |
| 5 | 削除(保存と記録の削除)が Profile の中にある | GitHub の Danger zone と同じく Profile の最後に区切って置く今の形でよい。赤の枠と確認の文は維持 |
| 6 | 公式のお知らせの絞り込みが、390px で「障害」だけ2段目に落ちる | 横スクロールの1段にするか、件数を外して幅を詰める。見出しの下線は、全行に付くと重いので、押せることは行全体で示す |

## Codex に聞きたいこと
- 上の6つへの賛否と、別の案
- Claude が見落としている使いにくさ(特に iPhone の幅、キーボード・スクリーンリーダー)
- 構造を変えるときに壊れやすい箇所(ルーティング `src/app/router.ts`、戻る先 `settingsOrigin`、試験)
