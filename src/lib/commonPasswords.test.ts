import { describe, expect, it } from 'vitest'
import { PASSWORD_MIN_LENGTH } from '../data/backend.ts'
import { isCommonPassword } from './commonPasswords.ts'
import listText from './commonPasswords.txt?raw'

describe('よく使われるパスワードの照合(ASVS V6.2.4)', () => {
  const list = listText.split('\n').filter((line) => line !== '')

  it('TST-AUTH2-11 一覧は 3000 件以上で、どれも最短の長さ以上・小文字・重複なし', () => {
    expect(list.length).toBeGreaterThanOrEqual(3000)
    expect(new Set(list).size).toBe(list.length)
    for (const word of list) {
      expect(word.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH)
      expect(word).toBe(word.toLowerCase())
    }
  })

  it('TST-AUTH2-11 一覧にあるものは大文字・小文字を問わず true、ないものは false', async () => {
    expect(await isCommonPassword('password')).toBe(true)
    expect(await isCommonPassword('PassWord1')).toBe(true)
    expect(await isCommonPassword('correct horse battery staple')).toBe(false)
  })
})
