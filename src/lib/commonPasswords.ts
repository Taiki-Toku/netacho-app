// よく使われるパスワードの照合(ASVS 5.0.0 V6.2.4。詳細設計 9.4)
// 一覧は SecLists(MIT License、Copyright (c) 2018 Daniel Miessler)の
// Passwords/Common-Credentials/xato-net-10-million-passwords-100000.txt を(許諾の全文は commonPasswords.LICENSE)、多い順に 8 文字以上・表示できる ASCII だけ・小文字で重複なしにして上位 3000 件を取ったもの。
// 一覧は大きい(約 27 KB)ので、パスワードを決める画面で送るときにだけ別のファイルとして読み込む。
// 照合は画面の中だけ(Supabase の無料の範囲ではサーバーで照合できない)。強い守りは認証アプリの2段目が担う
/** 一覧の文を読む関数から、照合の関数を作る。読めなかったら覚えずに次の呼び出しで読み直す(試験で読み込みの失敗を作るため分けている) */
export function createCommonPasswordCheck(loadText: () => Promise<string>): (password: string) => Promise<boolean> {
  let loaded: Promise<ReadonlySet<string>> | null = null
  return async (password) => {
    loaded ??= loadText().then(
      (text) => new Set(text.split('\n').filter((line) => line !== '')),
      (error: unknown) => {
        loaded = null // 次に送るときに読み直す
        throw error
      },
    )
    const list = await loaded
    return list.has(password.toLowerCase())
  }
}

/** よく使われるパスワードなら true。大文字と小文字は区別しない。一覧を読めなければ例外(呼ぶ側で通信の失敗として扱い、送らない) */
export const isCommonPassword = createCommonPasswordCheck(() => import('./commonPasswords.txt?raw').then((module) => module.default))

export const COMMON_PASSWORD_TEXT = 'このパスワードはよく使われているため使えません。別のパスワードにしてください。'
