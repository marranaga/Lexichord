import { describe, expect, it } from 'vitest'
import {
  isImportable,
  MAX_OUTLINES_PER_WORD,
  parsePloverDict,
  searchDict,
  selectWords,
  type PloverDict
} from '@core/io/plover'
import { strokeFromKeys, type StenoKey } from '@core/steno/keys'

function parsed(json: string): { dict: PloverDict; skipped: number } {
  const result = parsePloverDict(json)
  if (!result.ok) throw new Error(result.message)
  return result
}

const dictOf = (entries: Record<string, string>): PloverDict => parsed(JSON.stringify(entries)).dict

describe('isImportable', () => {
  it.each(['cat', 'the', 'two words', 'café', 'a', 'I', 'x-ray'])('accepts %j', (t) => {
    expect(isImportable(t)).toBe(true)
  })

  it.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['a Plover command', '{PLOVER:ADD_TRANSLATION}'],
    ['a suffix', '{^s}'],
    ['a glue/attach', '{&a}'],
    ['a retrospective meta', '=retro_transform'],
    ['an equals sign inside', 'x=y'],
    ['punctuation alone', '.'],
    ['a digit alone', '1'],
    ['a control character', 'tab\there'],
    ['a newline', 'two\nlines']
  ])('rejects %s', (_name, t) => {
    expect(isImportable(t)).toBe(false)
  })
})

describe('parsePloverDict', () => {
  it('keeps words with every outline and drops commands and suffixes', () => {
    const { dict, skipped } = parsed(
      '{"KAT":"cat","KAT/TKPWHR":"cat","S-P":"{^ ^}","TK-LS":"{PLOVER:ADD_TRANSLATION}","-T":"the"}'
    )
    expect([...dict.keys()].sort()).toEqual(['cat', 'the'])
    expect(dict.get('cat')).toEqual([['KAT'], ['KAT', 'TKPWHR']])
    expect(dict.get('the')).toEqual([['-T']])
    expect(skipped).toBe(2)
  })

  it('puts the shortest outline first, since JSON key order means nothing', () => {
    const { dict } = parsed('{"KA/T":"cat","KAT":"cat","KA/TA/TA":"cat"}')
    expect(dict.get('cat')).toEqual([['KAT'], ['KA', 'T'], ['KA', 'TA', 'TA']])
  })

  it('keeps file order among outlines that are equally short', () => {
    const { dict } = parsed('{"TKOG":"dog","TKAUG":"dog"}')
    expect(dict.get('dog')).toEqual([['TKOG'], ['TKAUG']])
  })

  it('caps the outlines kept per word', () => {
    const outlines = ['KAT', 'KAT/T', 'KAT/S', 'KAT/D', 'KAT/Z', 'KAT/TK', 'KAT/TP', 'KAT/TW', 'KAT/TH', 'KAT/TR', 'KAT/TA', 'KAT/TO']
    expect(outlines.length).toBeGreaterThan(MAX_OUTLINES_PER_WORD)
    const entries = Object.fromEntries(outlines.map((o) => [o, 'cat']))
    const kept = parsed(JSON.stringify(entries)).dict.get('cat')
    expect(kept).toHaveLength(MAX_OUTLINES_PER_WORD)
    expect(kept?.[0]).toEqual(['KAT']) // the shortest outline survives the cut
  })

  it('normalizes outlines and skips keys that are not valid steno', () => {
    const { dict, skipped } = parsed('{"TS":"tees","kat":"cat","KAT":"cat","??":"huh"}')
    expect(dict.get('tees')).toEqual([['T-S']])
    expect(dict.get('cat')).toEqual([['KAT']])
    expect(dict.has('huh')).toBe(false)
    expect(skipped).toBe(2)
  })

  it('skips entries whose translation is not a string', () => {
    const { dict, skipped } = parsed('{"KAT":"cat","TKOG":42,"SUPB":null,"PHAOPB":["moon"]}')
    expect([...dict.keys()]).toEqual(['cat'])
    expect(skipped).toBe(3)
  })

  it('returns a failed result, not an exception, for malformed JSON', () => {
    const result = parsePloverDict('{"KAT": "cat",')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toMatch(/JSON/i)
  })

  it.each(['[]', 'null', '42', '"text"'])('rejects %s as not a dictionary', (json) => {
    const result = parsePloverDict(json)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toMatch(/dictionary/i)
  })

  it('reads an empty dictionary as no words', () => {
    expect(parsed('{}')).toMatchObject({ dict: new Map(), skipped: 0 })
  })

  it('handles a 300,000-entry dictionary quickly and searches it within a limit', () => {
    const left = ['S-', 'T-', 'K-', 'P-', 'W-', 'H-', 'R-'] as StenoKey[]
    const right = ['-F', '-R', '-P', '-B', '-L', '-G', '-T', '-S', '-D', '-Z'] as StenoKey[]
    const vowels = ['A-', 'O-', '-E', '-U'] as StenoKey[]
    const subset = <T,>(keys: T[], mask: number): T[] => keys.filter((_, i) => mask & (1 << i))
    const entries: Record<string, string> = {}
    let n = 0
    for (let l = 0; l < 128 && n < 300_000; l++) {
      for (let v = 1; v < 16 && n < 300_000; v++) {
        for (let r = 0; r < 1024 && n < 300_000; r++, n++) {
          const keys = [...subset(left, l), ...subset(vowels, v), ...subset(right, r)]
          entries[strokeFromKeys(keys)] = `word${n}`
        }
      }
    }
    const json = JSON.stringify(entries)
    expect(Object.keys(entries).length).toBe(300_000)

    const start = performance.now()
    const { dict } = parsed(json)
    expect(performance.now() - start).toBeLessThan(2000)
    expect(dict.size).toBe(300_000)

    const hits = searchDict(dict, 'word1', 25)
    expect(hits.length).toBeLessThanOrEqual(25)
    expect(hits[0].word).toBe('word1')
  })
})

describe('searchDict', () => {
  const dict = dictOf({
    KAT: 'cat',
    KAT2: 'x', // invalid, ignored
    KA: 'car',
    KAR: 'carpet',
    SKAT: 'scat',
    KAEUT: 'cute',
    KAPBT: 'Cat'
  })

  it('ranks exact matches, then prefixes, then other matches, shortest first', () => {
    expect(searchDict(dict, 'cat', 10).map((w) => w.word)).toEqual(['Cat', 'cat', 'scat'])
    expect(searchDict(dict, 'ca', 10).map((w) => w.word)).toEqual(['car', 'Cat', 'cat', 'carpet', 'scat'])
  })

  it('ignores case and surrounding spaces in the query', () => {
    expect(searchDict(dict, '  CAT ', 10).map((w) => w.word)).toEqual(['Cat', 'cat', 'scat'])
  })

  it('returns at most `limit` results and nothing for a blank query', () => {
    expect(searchDict(dict, 'ca', 2)).toHaveLength(2)
    expect(searchDict(dict, '   ', 10)).toEqual([])
    expect(searchDict(dict, 'zzz', 10)).toEqual([])
    expect(searchDict(dict, 'ca', 0)).toEqual([])
  })

  it('returns each word with its outlines', () => {
    expect(searchDict(dict, 'carpet', 5)).toEqual([{ word: 'carpet', outlines: [['KAR']] }])
  })
})

describe('selectWords', () => {
  const dict = dictOf({ KAT: 'cat', TKOG: 'dog', EU: 'I' })

  it('finds words in the order given and lists the ones that are missing', () => {
    expect(selectWords(dict, ['dog', 'unicorn', 'cat'])).toEqual({
      found: [
        { word: 'dog', outlines: [['TKOG']] },
        { word: 'cat', outlines: [['KAT']] }
      ],
      missing: ['unicorn']
    })
  })

  it('falls back to a case-insensitive match and uses the dictionary spelling', () => {
    expect(selectWords(dict, ['Cat', 'i']).found.map((w) => w.word)).toEqual(['cat', 'I'])
  })

  it('trims, ignores blank entries, and does not repeat a word', () => {
    const result = selectWords(dict, [' cat ', '', '   ', 'cat', 'CAT', 'nope', 'nope'])
    expect(result.found.map((w) => w.word)).toEqual(['cat'])
    expect(result.missing).toEqual(['nope'])
  })
})
