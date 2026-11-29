import { describe, expect, it } from 'vitest'
import { ID_ALPHABET, isItemId, newItemId, randomSuffix } from './ids'

/** Zdroj „náhody“, který postupně vrací zadané bajty. */
function sequence(...values: number[]) {
  let i = 0
  return (bytes: Uint8Array) => {
    for (let j = 0; j < bytes.length; j++) bytes[j] = values[i++ % values.length]!
    return bytes
  }
}

describe('ID položky', () => {
  it('abeceda odpovídá README hubu', () => {
    expect(ID_ALPHABET).toBe('abcdefghjkmnpqrstuvwxyz23456789')
    expect(ID_ALPHABET).not.toMatch(/[0o1li]/)
  })

  it('má tvar <klíč>-<5 znaků z abecedy>', () => {
    for (let i = 0; i < 200; i++) {
      const id = newItemId('hub', new Set())
      expect(id).toMatch(/^hub-[abcdefghjkmnpqrstuvwxyz23456789]{5}$/)
      expect(isItemId(id, 'hub')).toBe(true)
    }
  })

  it('mapuje bajty na abecedu a zahodí bajty nad násobkem délky abecedy', () => {
    // 31 * 8 = 248, bajty 248–255 by zvýhodnily začátek abecedy.
    expect(randomSuffix(sequence(255, 248, 0, 1, 30, 31, 61))).toBe('ab9a9')
  })

  it('vyhne se ID, která v projektu už jsou', () => {
    const taken = new Set(['hub-aaaaa'])
    expect(newItemId('hub', taken, sequence(0, 0, 0, 0, 0, 1))).not.toBe('hub-aaaaa')
  })

  it('bez klíče projektu ID nevytvoří', () => {
    expect(() => newItemId('', new Set())).toThrow(/key/)
  })

  it('isItemId odmítne cizí klíč a znaky mimo abecedu', () => {
    expect(isItemId('hub-k7f2q', 'hub')).toBe(true)
    expect(isItemId('me-k7f2q', 'hub')).toBe(false)
    expect(isItemId('hub-k7f2o', 'hub')).toBe(false)
    expect(isItemId('hub-k7f2', 'hub')).toBe(false)
  })
})
