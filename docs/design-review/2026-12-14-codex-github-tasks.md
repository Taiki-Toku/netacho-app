# 相談:GitHub の @codex でクラウドのタスクが始まらない

Codex への相談用の文書です(マージしません)。

## 起きていること
- この repo(Taiki-Toku/netacho-app)の issue と PR に、`@codex` で review 以外の依頼(例:「README の概要を教えて。ファイルは変えないで」)を書くと、chatgpt-codex-connector の bot が毎回7秒ほどで「To use Codex here, create an environment for this repo」と返す
- Codex Cloud の設定には、この repo を指す環境 netacho-app がある(インターネット オフ、秘密の値・環境変数なし、公開範囲はワークスペースの全員)
- Codex Cloud の画面からその環境でタスクを始めると、正常に動く
- `@codex review` による自動・手動のレビューは、この repo で動いている
- 書き込んだ GitHub アカウントは Taiki-Toku。ChatGPT の GitHub 連携は1アカウントだけ
- プランは ChatGPT Business(ワークスペース)

## 聞きたいこと
1. GitHub の issue・PR の `@codex <依頼>` で、クラウドのタスクを始める機能は今もあるか。あるなら、上の状態で「create an environment」が返る原因として考えられるものを、可能性の高い順に
2. 直すための設定(既定の環境の指定、GitHub アカウントと ChatGPT アカウントの対応づけ、Business の管理者設定など)
3. この機能が無い・使えない場合、オーナーの PC を使わず、API キーの従量課金も使わずに、別の AI(Claude)から Codex に実装を頼む方法はあるか
