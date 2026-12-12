// 開いた記事の記録(フェーズ2 段2。詳細設計 7.5、REQ-F-18)。
// 詳細の画面で記事を表示できたときに1回だけ記録する。同じ表示の中で同じ記事は1回だけ送る。
// 失敗しても画面には何も出さない(記録は読むことの邪魔をしない)。見本のモードでは何もしない(既定の値)
import { createContext, useContext } from 'react'
import type { OpensApi } from './backend.ts'

export type RecordOpen = (id: string) => void

export function createOpenRecorder(opens: OpensApi): RecordOpen {
  const sent = new Set<string>()
  return (id) => {
    if (sent.has(id)) return
    sent.add(id)
    opens.record(id).catch(() => {
      // 失敗したら、次に開いたときにもう一度送れるようにする(画面には出さない)
      sent.delete(id)
    })
  }
}

const noop: RecordOpen = () => undefined
const OpenRecorderContext = createContext<RecordOpen>(noop)
export const OpenRecorderProvider = OpenRecorderContext.Provider

export function useRecordOpen(): RecordOpen {
  return useContext(OpenRecorderContext)
}
