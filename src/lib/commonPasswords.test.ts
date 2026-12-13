import { describe, expect, it } from 'vitest'
import { PASSWORD_MIN_LENGTH } from '../data/backend.ts'
import { createCommonPasswordCheck, isCommonPassword } from './commonPasswords.ts'
import listText from './commonPasswords.txt?raw'

describe('よく使われるパスワードの照合(ASVS V6.2.4)', () => {
  const list = listText.split('\n').filter((line) => line !== '')

  it('TST-AUTH2-11 一覧は 3000 件以上で、どれも最短の長さ以上・小文字・重複なし', () => {
    expect(list.length).toBeGreaterThanOrEqual(3000)
    expect(new Set(list).size).toBe(list.length)
    for (const word of list) {
      expect(word.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH)
      expect(word).toBe(word.toLowerCase())
      expect(word).toMatch(/^[\x21-\x7e]+$/)
    }
  })

  it('TST-AUTH2-11 一覧にあるものは大文字・小文字を問わず true、ないものは false', async () => {
    expect(await isCommonPassword('password')).toBe(true)
    expect(await isCommonPassword('PassWord1')).toBe(true)
    expect(await isCommonPassword('correct horse battery staple')).toBe(false)
  })

  it('TST-AUTH2-11 一覧を読めなければ例外にし(送らない側)、次に呼んだときに読み直す', async () => {
    let calls = 0
    const check = createCommonPasswordCheck(() => {
      calls += 1
      return calls === 1 ? Promise.reject(new Error('chunk')) : Promise.resolve('password\n')
    })
    await expect(check('password')).rejects.toThrow('chunk')
    expect(await check('Password')).toBe(true)
    expect(calls).toBe(2)
  })
})
