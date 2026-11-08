import { describe, expect, it } from 'vitest'
import {
  formatOutline,
  parseOutline,
  parseStroke,
  strokeFromKeys,
  STENO_KEYS
} from '@core/steno/keys'

describe('parseStroke', () => {
  it('round-trips the all-keys stroke', () => {
    expect(parseStroke('STKPWHRAO*EUFRPBLGTSDZ')).toBe('STKPWHRAO*EUFRPBLGTSDZ')
  })

  it('keeps simple left-to-right strokes as written', () => {
    expect(parseStroke('KAT')).toBe('KAT')
    expect(parseStroke('*EUPB')).toBe('*EUPB')
  })

  it('distinguishes right-side T from left-side T', () => {
    expect(parseStroke('-T')).toBe('-T')
    expect(parseStroke('T')).toBe('T')
  })

  it('needs no hyphen when a vowel or star is present', () => {
    expect(parseStroke('EU')).toBe('EU')
    expect(parseStroke('AOEU')).toBe('AOEU')
    expect(parseStroke('TPHAPB')).toBe('TPHAPB')
  })

  it('inserts the hyphen when only consonants straddle the vowel gap', () => {
    expect(parseStroke('SKWR-FPLT')).toBe('SKWR-FPLT')
    expect(parseStroke('TS')).toBe('T-S')
    expect(parseStroke('KT')).toBe('K-T')
  })

  it('treats digits as number-bar keys and # as the same keys', () => {
    expect(parseStroke('1')).toBe('1')
    expect(parseStroke('#S')).toBe('1')
    expect(parseStroke('1234')).toBe(parseStroke('#STPH'))
    expect(parseStroke('1234')).toBe('1234')
    expect(parseStroke('1-9')).toBe('1-9')
    expect(parseStroke('50')).toBe('50')
  })

  it('keeps # when no key can be shown as a digit', () => {
    expect(parseStroke('#KW')).toBe('#KW')
    expect(parseStroke('#')).toBe('#')
  })

  it('rejects keys out of steno order', () => {
    expect(parseStroke('DS')).toBeNull()
    expect(parseStroke('05')).toBeNull()
    expect(parseStroke('AA')).toBeNull()
  })

  it('rejects empty, lowercase, and unknown characters', () => {
    expect(parseStroke('')).toBeNull()
    expect(parseStroke('kat')).toBeNull()
    expect(parseStroke('K A T')).toBeNull()
    expect(parseStroke('KAT!')).toBeNull()
    expect(parseStroke('--')).toBeNull()
  })
})

describe('strokeFromKeys', () => {
  it('builds the canonical stroke from pressed keys in any order', () => {
    expect(strokeFromKeys(['-T', 'A-', 'K-'])).toBe('KAT')
    expect(strokeFromKeys(['-T'])).toBe('-T')
    expect(strokeFromKeys(['#', 'S-'])).toBe('1')
  })

  it('exposes the key order', () => {
    expect(STENO_KEYS).toHaveLength(23)
    expect(STENO_KEYS[0]).toBe('#')
  })

  it('throws on an empty chord', () => {
    expect(() => strokeFromKeys([])).toThrow()
  })
})

describe('outlines', () => {
  it('parses multi-stroke outlines split on /', () => {
    expect(parseOutline('KAT/TEFT')).toEqual(['KAT', 'TEFT'])
  })

  it('normalizes each stroke', () => {
    expect(parseOutline('#S/TS')).toEqual(['1', 'T-S'])
  })

  it('rejects empty strokes and invalid strokes', () => {
    expect(parseOutline('KAT//TEFT')).toBeNull()
    expect(parseOutline('')).toBeNull()
    expect(parseOutline('KAT/')).toBeNull()
    expect(parseOutline('KAT/dog')).toBeNull()
  })

  it('formats an outline with /', () => {
    expect(formatOutline(['KAT', 'TEFT'])).toBe('KAT/TEFT')
  })
})
