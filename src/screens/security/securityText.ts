// ログインとセキュリティのページで共通に使う文言と小さな関数(詳細設計 9.3)
import type { AuthResult } from '../../data/backend.ts'

export const CODE_LENGTH = 6

/** 確認コードの欄:全角の数字も半角にし、数字だけを6桁まで */
export function digitsOnly(value: string): string {
  return value.normalize('NFKC').replace(/\D/g, '').slice(0, CODE_LENGTH)
}

/** セットアップキーを4文字ずつ区切って見せる(写し間違いを減らす。コピーは区切らない元の値) */
export function groupKey(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret
}

/** 失敗の文言。理由と次にすることを出す。理由が分からないときは、検査を通った記号をエラーコードとして添える */
export function failureText(result: AuthResult & { ok: false }): string {
  switch (result.reason) {
    case 'invalid-code':
      return 'コードが正しくないか、有効期限が切れています。認証アプリに今表示されているコードを入力してください。'
    case 'weak-password':
      return 'このパスワードは使えません。短い、よく使われている、または前と同じパスワードです。'
    case 'wrong-current-password':
      return '現在のパスワードが正しくありません。'
    case 'reauth-needed':
      return '変更するには、メールの確認コードでログインし直してから、もう一度お試しください。'
    case 'needs-aal2':
      return 'この操作には、認証アプリのコードでのログインが必要です。ログアウトし、パスワードとコードでログインし直してから、もう一度お試しください。'
    case 'session-expired':
      return 'ログインの有効期限が切れています。ログアウトしてログインし直してから、もう一度お試しください。'
    case 'rate-limit':
      return '試行回数の上限に達しました。しばらく待ってから、もう一度お試しください。'
    case 'network':
      return '通信できませんでした。接続を確認して、もう一度お試しください。'
    case 'invalid-credentials':
    case 'not-allowed':
    case 'unknown':
      return `できませんでした。画面を読み込み直して、もう一度お試しください。続く場合は、エラーコード ${result.code ?? 'なし'} をお知らせください。`
  }
}
