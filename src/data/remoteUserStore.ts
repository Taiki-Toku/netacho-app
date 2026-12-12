// Supabase モードの保存の置き場(詳細設計 7.3)。UserStore の形は localStorage 版と同じなので、画面は変えない。
// - 保存はアカウント(user_saves)に置く。付け外しは先に画面を変え、失敗したら元に戻して知らせる(楽観的な更新)
// - 端末に残っているフェーズ1の保存は、start() で1回だけアカウントへ移し、移せたら端末の保存だけを消す
// - 前の版の評価・メモ(feedback)は端末のまま(アカウントへは上げない。メモに会社の情報が入りうるため)
import { IMPORT_CHUNK, type SavesApi } from './backend.ts'
import type { LocalUserStore, UserState, UserStore } from './userStore.ts'

export interface RemoteUserStore extends UserStore {
  /** 端末の保存を移し、アカウントの保存を読む。失敗しても例外は投げない(知らせを出す) */
  start: () => Promise<void>
}

export const MESSAGES = {
  toggleFailed: '保存を変えられませんでした。通信を確かめてください',
  loadFailed: '保存を読み込めませんでした',
  importFailed: 'この端末の保存をアカウントに移せませんでした。次に開いたときにもう一度試します。',
  clearFailed: 'アカウントの保存と記録を消せませんでした',
  imported: (count: number) => `この端末の保存${count}件をアカウントに移しました`,
  importedNone: 'この端末の保存は、すでにアカウントにありました',
} as const

/**
 * clearAccountExtra:「すべて削除」で、保存と一緒に消すアカウントの記録(開いた記事。詳細設計 7.5)
 */
export function createRemoteUserStore(
  saves: SavesApi,
  local: LocalUserStore,
  notify: (message: string) => void,
  clearAccountExtra: () => Promise<void> = () => Promise.resolve(),
): RemoteUserStore {
  let state: UserState = { saved: [], feedback: local.getState().feedback }
  let loaded = false
  // 読み込みが終わる前に付け外ししたもの(読み込んだ一覧に重ねる)
  const pending = new Map<string, boolean>()
  const listeners = new Set<() => void>()
  // start は1回だけ動かす(StrictMode で2回呼ばれても、同じ処理を返す)
  let started: Promise<void> | null = null
  // 読み込みの途中で「すべて削除」したら、届いた一覧は捨てる
  let cleared = false

  function commit(saved: readonly string[]) {
    state = { saved, feedback: local.getState().feedback }
    for (const listener of listeners) listener()
  }

  function apply(saved: readonly string[], id: string, on: boolean): readonly string[] {
    const without = saved.filter((other) => other !== id)
    return on ? [...without, id] : without
  }

  async function importDeviceSaves() {
    const deviceSaved = local.getState().saved
    if (deviceSaved.length === 0) return
    let inserted = 0
    try {
      for (let start = 0; start < deviceSaved.length; start += IMPORT_CHUNK) {
        inserted += await saves.importIds(deviceSaved.slice(start, start + IMPORT_CHUNK))
      }
    } catch {
      // 端末の保存は消さずに残し、次に開いたときにもう一度試す
      notify(MESSAGES.importFailed)
      return
    }
    local.clearSaved()
    // 知らせるのは実際に入った件数(記事が無い id・保存済みは数えない)
    notify(inserted > 0 ? MESSAGES.imported(inserted) : MESSAGES.importedNone)
  }

  async function load() {
    await importDeviceSaves()
    let ids: string[]
    try {
      ids = await saves.list()
    } catch {
      notify(MESSAGES.loadFailed)
      return
    }
    loaded = true
    if (cleared) return
    let saved: readonly string[] = ids
    for (const [id, on] of pending) saved = apply(saved, id, on)
    pending.clear()
    commit(saved)
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start() {
      started ??= load()
      return started
    },
    toggleSaved(id) {
      const on = !state.saved.includes(id)
      commit(apply(state.saved, id, on))
      if (!loaded) pending.set(id, on)
      const request = on ? saves.add(id) : saves.remove(id)
      request.catch(() => {
        // 画面がまだこの操作のままなら元に戻す(後から別の操作をしていれば、そちらを優先する)
        if (state.saved.includes(id) === on) commit(apply(state.saved, id, !on))
        if (!loaded) pending.set(id, !on)
        notify(MESSAGES.toggleFailed)
      })
      return on
    },
    clear() {
      // 端末(保存の残りと前の版の評価・メモ)はすぐ消し、アカウントの保存は通信で消す
      local.clear()
      pending.clear()
      cleared = true
      commit([])
      // 移し替えの途中なら、それが終わってから消す(後から移した保存がアカウントに残らないように)
      void (started ?? Promise.resolve())
        .then(() => Promise.all([saves.removeAll(), clearAccountExtra()]))
        .catch(() => {
          notify(MESSAGES.clearFailed)
        })
    },
  }
}
