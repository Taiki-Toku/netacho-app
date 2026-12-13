// よく使われるパスワードの照合(ASVS 5.0.0 V6.2.4。詳細設計 9.4)
// 一覧は SecLists(MIT License、Copyright (c) 2018 Daniel Miessler)の
// Passwords/Common-Credentials/xato-net-10-million-passwords-100000.txt を、多い順に 8 文字以上・表示できる ASCII だけ・小文字で重複なしにして上位 3000 件を取ったもの。
// 一覧は大きい(約 27 KB)ので、パスワードを決める画面で送るときにだけ別のファイルとして読み込む。
// 照合は画面の中だけ(Supabase の無料の範囲ではサーバーで照合できない)。強い守りは認証アプリの2段目が担う
let loaded: Promise<ReadonlySet<string>> | null = null

function load(): Promise<ReadonlySet<string>> {
  loaded ??= import('./commonPasswords.txt?raw').then(
    (module) => new Set(module.default.split('\n').filter((line) => line !== '')),
    (error: unknown) => {
      loaded = null // 次に送るときに読み直す
      throw error
    },
  )
  return loaded
}

/** よく使われるパスワードなら true。大文字と小文字は区別しない。一覧を読めなければ例外(呼ぶ側で通信の失敗として扱う) */
export async function isCommonPassword(password: string): Promise<boolean> {
  const list = await load()
  return list.has(password.toLowerCase())
}

export const COMMON_PASSWORD_TEXT = 'このパスワードはよく使われているため使えません。別のパスワードにしてください。'
