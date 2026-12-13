# K-107 時々落ちる試験 TST-RF-02 を安定させる(Codex 向け)

## 目的
`src/data/DataProvider.test.tsx` の試験が、CI でまれに落ちる。試験を直して、CI の負荷に関係なく毎回同じ結果になるようにする。リスクは低(試験のファイルだけ)。

## 起きたこと(事実)
- 2026-12-14 01:24 JST、PR #108 の CI(run 49133815318 の1回目、job `check`)で1件だけ失敗。PR #108 はこのファイルを触っていない。1回の再実行で緑
- 失敗した試験:`TST-RF-02 裏の読み直しの間も今のデータが出たまま(読み込み中にならない)。読み直し中の2回目は始まらない`
- 失敗の行:`src/data/DataProvider.test.tsx:171` の `expect(probe.calls()).toBe(2)` で `expected 1 to be 2`(表示に戻しても裏の読み直しが始まらなかった)
- 手元(Linux、Node 22)で、このファイルだけ 18 回、全体 5 回を CPU に負荷をかけて回しても再現しなかった

## 原因の見立て(推測。確かめてから直すこと)
- `DataProvider.tsx` は、イベントの処理から今の状態を見るために `stateRef` を使い、`useEffect` の中で `stateRef.current = state` に書き換えている
- 試験は `await screen.findByText('ready:…')` で画面の文字を確かめた直後に `becomeVisible()` を呼ぶ。画面の文字は描画の確定で変わるが、`useEffect`(passive effect)はその後に走るので、CI が遅いと `stateRef.current` がまだ `loading` のままで `refreshIfStale()` が何もしない、という隙間がありうる
- 裏づけ:手元で `stateRef.current` の書き換えを 30ms 遅らせると、同じファイルの 5 件が落ち、そのうち 171 行は CI と同じ `expected 1 to be 2` になった。同じ形(`findByText` の直後にイベント)の試験は 121・151・171 行と、`refresh` ボタンを押す 197・218 行のあたりにもある

## やること
1. まず `git branch --show-current` が `codex/k107-rf02` であることを確かめる。違えば何も変えずに止まって報告する
2. 見立てが正しいかを確かめる(違えば、本当の原因を探す)
3. `src/data/DataProvider.test.tsx` だけを直す。同じ隙間がある他の試験も、同じ形で直す。たとえば、画面の文字を待ったあとに effect まで流し切ってから次の操作をする、など。書き方は任せる
4. 試験の意味(何を確かめているか)は変えない。試験の数を減らさない。`it.skip`・`retry`・待ち時間を長くするだけの直しはしない
5. 隙間が残っていないことを、遅れを入れた状態でも確かめる(上の「30ms 遅らせる」を一時的に入れて全部通ること。確かめたら必ず元に戻す)
6. CI と同じ手順を通す:`npx --no-install tsc --noEmit`、`npm run lint`、`npm test -- --run`、`npm run build`。加えて、このファイルだけを 30 回続けて回し、失敗が 0 回であること

## 触ってはいけないもの
- `src/data/DataProvider.test.tsx` 以外のファイル(この依頼文を除く)。アプリ本体の直しが要ると考えたら、直さずに理由と案を最後の報告に書く
- `.github/`、`package.json`・`package-lock.json`(依存の追加・更新)、vitest の設定
- `git commit`・`git push` はしない(オーナーの1行が行う)

## 最後にすること
- コミットの文面を `.tmp/k107-commit.txt` に UTF-8 で書く。1行目は日本語の題「時々落ちる試験 TST-RF-02 を安定させる(K-107)」。本文に「何をしたか/なぜ(原因)/危ない点/試験の結果(30 回の結果を含む)」を日本語で書き、最後の行に `実装:Codex` と書く
- 最後の報告(標準出力)にも同じ内容を書く
