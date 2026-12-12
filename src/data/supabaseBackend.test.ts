// supabaseBackend の試験。supabase-js の createClient を偽物に差し替え、通信はしない
import { beforeEach, describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()

// 問い合わせの差し替え:呼ばれた順に [関数名, 引数] を残し、await すると result を返す
let queryCalls: [string, unknown[]][] = []
let queryResult: { data: unknown; error: unknown } = { data: [], error: null }
function queryBuilder() {
  const builder = {
    select: (...args: unknown[]) => record('select', args),
    gte: (...args: unknown[]) => record('gte', args),
    order: (...args: unknown[]) => record('order', args),
    limit: (...args: unknown[]) => record('limit', args),
    insert: (...args: unknown[]) => record('insert', args),
    delete: (...args: unknown[]) => record('delete', args),
    eq: (...args: unknown[]) => record('eq', args),
    neq: (...args: unknown[]) => record('neq', args),
    then: (resolve: (value: typeof queryResult) => unknown) => Promise.resolve(queryResult).then(resolve),
  }
  function record(name: string, args: unknown[]) {
    queryCalls.push([name, args])
    return builder
  }
  return builder
}
const from = vi.fn((table: string) => {
  queryCalls.push(['from', [table]])
  return queryBuilder()
})

const rpc = vi.fn((name: string, args: unknown) => {
  queryCalls.push(['rpc', [name, args]])
  return Promise.resolve(queryResult)
})

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { signOut, getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }) }, from, rpc }),
}))

const { createSupabaseBackend } = await import('./supabaseBackend.ts')
const { FeedLoadError } = await import('./backend.ts')

describe('公式フィードの読み込み', () => {
  const config = { url: 'https://example.supabase.co', publishableKey: 'k' }
  const now = () => new Date('2026-11-20T00:00:00.000Z')

  beforeEach(() => {
    queryCalls = []
    queryResult = { data: [], error: null }
  })

  it('TST-FEEDUI-02 feed_entries から決まった列を、90 日前以後・sort_at の新しい順・最大 1000 件で読む', async () => {
    await createSupabaseBackend(config, now).loadFeed()
    expect(queryCalls).toEqual([
      ['from', ['feed_entries']],
      ['select', ['id,kind,vendor,product,title,url,published_at,sort_at,severity,cvss,cve_ids,status,title_ja,translate_status,summary,summary_ja,first_seen_at,exploited']],
      ['gte', ['sort_at', '2026-08-22T00:00:00.000Z']],
      ['order', ['sort_at', { ascending: false }]],
      ['limit', [1000]],
    ])
  })

  it('TST-FEEDUI-02 90 日前の時刻は、呼ぶたびに今の時刻から作る', async () => {
    let current = new Date('2026-11-20T00:00:00.000Z')
    const backend = createSupabaseBackend(config, () => current)
    await backend.loadFeed()
    current = new Date('2026-11-21T12:00:00.000Z')
    await backend.loadFeed()
    expect(queryCalls.filter(([name]) => name === 'gte').map(([, args]) => args[1])).toEqual(['2026-08-22T00:00:00.000Z', '2026-08-23T12:00:00.000Z'])
  })

  it('TST-FEEDUI-02 行は FeedEntry に変え、形の崩れた行は捨てる', async () => {
    queryResult = {
      data: [
        { id: 'r1', kind: 'release', vendor: 'v', product: 'p', title: '架空', url: null, published_at: null, sort_at: '2026-11-19T00:00:00+00:00', severity: null, cvss: null, cve_ids: null, status: null },
        { id: '', kind: 'release', sort_at: '2026-11-19T00:00:00+00:00' },
      ],
      error: null,
    }
    const entries = await createSupabaseBackend(config, now).loadFeed()
    expect(entries.map((entry) => entry.id)).toEqual(['r1'])
  })

  it('TST-TRUI-02 問い合わせの列に title_ja・translate_status が入り、done の行だけ訳を持つ', async () => {
    const base = { kind: 'release', vendor: 'v', product: 'p', title: 'Fictional title', url: null, published_at: null, sort_at: '2026-11-19T00:00:00+00:00', severity: null, cvss: null, cve_ids: null, status: null }
    queryResult = {
      data: [
        { ...base, id: 't1', title_ja: '架空の訳', translate_status: 'done' },
        { ...base, id: 't2', title_ja: '架空の訳', translate_status: 'pending' },
      ],
      error: null,
    }
    const entries = await createSupabaseBackend(config, now).loadFeed()
    const select = queryCalls.find(([name]) => name === 'select')?.[1][0]
    expect(String(select).split(',')).toEqual(expect.arrayContaining(['title_ja', 'translate_status']))
    expect(entries.map((entry) => entry.titleJa)).toEqual(['架空の訳', undefined])
  })

  it('失敗したら FeedLoadError を投げ、文言には code だけを添える(サーバーの文言は出さない)', async () => {
    queryResult = { data: null, error: { code: 'PGRST301', message: 'サーバーの詳しい文言' } }
    const failed = createSupabaseBackend(config, now).loadFeed()
    await expect(failed).rejects.toBeInstanceOf(FeedLoadError)
    await expect(failed).rejects.toHaveProperty('message', '公式フィードを読み込めませんでした(PGRST301)')

    // 形の合わない code は添えない
    queryResult = { data: null, error: { code: '<b>x</b>', message: 'サーバーの詳しい文言' } }
    await expect(createSupabaseBackend(config, now).loadFeed()).rejects.toHaveProperty('message', '公式フィードを読み込めませんでした')
  })
})

describe('ログアウト', () => {
  beforeEach(() => {
    signOut.mockReset()
  })

  it('ふつうは既定(global)の1回で終わる', async () => {
    signOut.mockResolvedValue({ error: null })
    await createSupabaseBackend({ url: 'https://example.supabase.co', publishableKey: 'k' }).auth.signOut()
    expect(signOut.mock.calls).toEqual([[]])
  })

  it('通信に失敗して error が返ったら、端末だけのログアウト(local)で端末のセッションを消す', async () => {
    signOut.mockResolvedValueOnce({ error: { name: 'AuthRetryableFetchError', status: 0 } }).mockResolvedValueOnce({ error: null })
    await createSupabaseBackend({ url: 'https://example.supabase.co', publishableKey: 'k' }).auth.signOut()
    expect(signOut.mock.calls).toEqual([[], [{ scope: 'local' }]])
  })

  it('例外が出ても local で消し、呼んだ側には例外を投げない', async () => {
    signOut.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce({ error: null })
    await expect(createSupabaseBackend({ url: 'https://example.supabase.co', publishableKey: 'k' }).auth.signOut()).resolves.toBeUndefined()
    expect(signOut.mock.calls).toEqual([[], [{ scope: 'local' }]])
  })
})

describe('アカウントの保存(user_saves。詳細設計 7.2・7.3)', () => {
  const config = { url: 'https://example.supabase.co', publishableKey: 'k' }

  beforeEach(() => {
    queryCalls = []
    queryResult = { data: [], error: null }
  })

  it('TST-PREF-06 一覧は item_id だけを保存した順に読み、形の違う行は捨てる', async () => {
    queryResult = { data: [{ item_id: 'a' }, { item_id: 3 }, null, { item_id: 'b' }], error: null }
    expect(await createSupabaseBackend(config).saves.list()).toEqual(['a', 'b'])
    expect(queryCalls).toEqual([
      ['from', ['user_saves']],
      ['select', ['item_id']],
      ['order', ['saved_at', { ascending: true }]],
      ['limit', [5000]],
    ])
  })

  it('TST-PREF-06 追加は item_id だけを送り(owner_id は送らない)、保存済み(23505)は失敗にしない', async () => {
    const saves = createSupabaseBackend(config).saves
    await saves.add('a')
    expect(queryCalls).toEqual([
      ['from', ['user_saves']],
      ['insert', [{ item_id: 'a' }]],
    ])
    queryResult = { data: null, error: { code: '23505', message: 'duplicate' } }
    await expect(saves.add('a')).resolves.toBeUndefined()
    queryResult = { data: null, error: { code: '42501', message: 'サーバーの文言' } }
    await expect(saves.add('a')).rejects.toThrow('保存を読み書きできませんでした(42501)')
  })

  it('TST-PREF-06 外すのは item_id で、すべて削除は全行に当たる条件で消す', async () => {
    const saves = createSupabaseBackend(config).saves
    await saves.remove('a')
    await saves.removeAll()
    expect(queryCalls).toEqual([
      ['from', ['user_saves']],
      ['delete', []],
      ['eq', ['item_id', 'a']],
      ['from', ['user_saves']],
      ['delete', []],
      ['neq', ['item_id', '']],
    ])
  })

  it('TST-PREF-07 移し替えは import_saves を呼び、入れた件数を返す。501 件は送らない', async () => {
    const saves = createSupabaseBackend(config).saves
    queryResult = { data: 2, error: null }
    expect(await saves.importIds(['a', 'b'])).toBe(2)
    expect(queryCalls).toEqual([['rpc', ['import_saves', { ids: ['a', 'b'] }]]])
    await expect(saves.importIds(Array.from({ length: 501 }, (_, i) => String(i)))).rejects.toThrow()
    expect(queryCalls).toHaveLength(1)
  })
})

describe('開いた記事の記録(item_opens。詳細設計 7.5)', () => {
  const config = { url: 'https://example.supabase.co', publishableKey: 'k' }

  beforeEach(() => {
    queryCalls = []
    queryResult = { data: [], error: null }
  })

  it('TST-PREF-13 記録は item_id だけを送り、同じ日の2回目(23505)は失敗にしない。すべて削除は全行の条件で消す', async () => {
    const opens = createSupabaseBackend(config).opens
    await opens.record('a')
    queryResult = { data: null, error: { code: '23505', message: 'duplicate' } }
    await expect(opens.record('a')).resolves.toBeUndefined()
    queryResult = { data: null, error: null }
    await opens.removeAll()
    expect(queryCalls).toEqual([
      ['from', ['item_opens']],
      ['insert', [{ item_id: 'a' }]],
      ['from', ['item_opens']],
      ['insert', [{ item_id: 'a' }]],
      ['from', ['item_opens']],
      ['delete', []],
      ['neq', ['item_id', '']],
    ])
  })
})

describe('enrollmentOf(詳細設計 9.3)', () => {
  it('otpauth://totp/ で始まる URI だけを残す', async () => {
    const { enrollmentOf } = await import('./supabaseBackend.ts')
    expect(enrollmentOf('f', 'S', 'otpauth://totp/NODAL:a?secret=S').uri).toBe('otpauth://totp/NODAL:a?secret=S')
    expect(enrollmentOf('f', 'S', 'https://example.com/').uri).toBeNull()
    expect(enrollmentOf('f', 'S', 'javascript:alert(1)')).toEqual({ id: 'f', secret: 'S', uri: null, qr: null })
  })
})

describe('本人の行(知人の招待)', () => {
  const config = { url: 'https://example.supabase.co', publishableKey: 'k' }

  beforeEach(() => {
    queryCalls = []
    queryResult = { data: [], error: null }
  })

  it('本人の行の is_owner と mfa_required を読む', async () => {
    queryResult = { data: [{ is_owner: true, mfa_required: false }], error: null }
    await expect(createSupabaseBackend(config).auth.membership()).resolves.toEqual({ isOwner: true, mfaRequired: false })
    expect(queryCalls).toContainEqual(['eq', ['user_id', 'u1']])
  })

  it('列が無い(0009 を流す前)ときは行なしとして扱い、ほかのエラーは例外にする', async () => {
    queryResult = { data: null, error: { code: '42703' } }
    await expect(createSupabaseBackend(config).auth.membership()).resolves.toBeNull()
    queryResult = { data: null, error: { code: '08006' } }
    await expect(createSupabaseBackend(config).auth.membership()).rejects.toThrow()
  })
})
