# 依頼 19-2:CVSS の数字の色を深刻度にそろえる(K-081)+TST-RF-02 の直し(詳細設計 5.10)

**状態:確定(2026-12-04。ヒアリング Q8 でリリース前に直すと決定)。設計は 03_詳細設計書.md v0.18 の 5.10 に写した。12-06 の結合の判定の後、12-07 の総合テストの前に流す。2件を1本の PR にする(どちらも小さく、同じ時期に入れるため)。**
**12-05 の変更:「このニュースについて」が全部空なら見出しを出さない直しは、19-1 へ移した(同じ行を触るため)。**

## 1件目:CVSS の数字の色(K-081)
脆弱性の一覧・詳細の右の CVSS の数字が、深刻度に関係なく --sev-critical(赤系)になっている(Medium 5.3 も赤。12-03、オーナーの iPhone)。数字の色を、深刻度の札(SeverityPill)と同じトークンにする。
- `VulnCard.tsx`・`VulnDetailScreen.tsx`:数字を囲む要素に `data-sev`(critical / high / medium / low / none)。severity が空なら none
- `VulnCard.module.css`・`VulnDetailScreen.module.css`:critical は今までどおり(既定の --sev-critical)、high → --sev-high、medium → --sev-medium、low → --sev-low、none → --muted
- 色は文字の札と必ず一緒に出ているので、色だけに頼らない決まり(仕様 1 章)は守られる。インラインの style は使わない
- 試験 TST-VULN-06(参考の差分にあり):4つの深刻度で `data-sev` が深刻度と同じになる
- コントラスト(2026-12-05 に計算):--sev-high 7.8:1、--sev-medium 8.7:1、--sev-low 8.0:1、--muted 6.7:1(どれも --surface に対して。4.5:1 以上)

## 2件目:TST-RF-02 がときどき落ちる(`PullIndicator.test.tsx` の `expect(app.calls()).toBe(2)`)
- 原因(2026-12-05 にクラウドで確かめた):`DataProvider.tsx` の `stateRef.current` は `useEffect` の中でだけ更新される。試験は見出しが出た直後に visibilitychange を送るので、effect がまだ走っていないと、状態を「読み込み中」と見なして読み直しを始めない。DataProvider に一時的に記録を足して6並列で 48 回回すと、失敗した2回とも、その時点の状態が「読み込み中」だった(失敗しなかった回には無い)
- 実機では、見出しが出てから effect が走るまでの数ミリ秒の間に、アプリを裏に回して 30 分後に開き直すことはできないので、本体は直さない
- 直し(参考の差分にあり):試験の側に `waitForFirstData()`(見出しを待ってから `act` で effect を流しきる)を足し、このファイルで1回目のデータを待つ5か所をこれに替える。待ち時間を延ばす直しではない
- 直した後:同じ6並列で 60 回、失敗 0・「読み込み中」の記録 0

## 変えるファイル(この6つと、この依頼文だけ)
- `src/components/VulnCard.tsx`・`VulnCard.module.css`、`src/screens/VulnDetailScreen.tsx`・`VulnDetailScreen.module.css`・`VulnDetailScreen.test.tsx`、`src/components/PullIndicator.test.tsx`

参考の差分 `19-2_cvss-color.diff` は netacho-app main 4e07f53 に当たる。2026-12-05 にクラウドの Node 22 で、この差分だけを当てて型チェック・lint・vitest 340 件の合格を確かめた(CI は Node 26)。**書き換えずにそのまま当てる。** 当たらないときは、当てずに止まって報告する。

## 確かめること(ジョブ)
1. 型チェック・lint・試験・ビルド(CLAUDE.md の6つ)
2. `npm test -- --run src/components/PullIndicator.test.tsx` を 10 回(1回ずつ実行する)。失敗の回数を報告に書く
3. 見た目が変わるので design-check で点検する。危ない場所に触れないので pr-reviewer は付けず、reviewer だけ

## 報告
- 変えた行と、design-check の結果
- テストが保証していないこと(少なくとも:iPhone で色が見分けられるか。総合テストの初日に見る)
- PR の本文を `<!-- pr-body -->` と `<!-- /pr-body -->` の間に書く。コミットの件名は「CVSS の数字の色を深刻度にそろえ TST-RF-02 の競合を直す K-081 依頼 19-2」
