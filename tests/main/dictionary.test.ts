import { afterEach, describe, expect, it } from 'vitest'
import { strokeFromKeys, type StenoKey } from '../../src/core/steno/keys'
import { LibraryError, LibraryRepo } from '../../src/main/db/repo'
import { openDatabase } from '../../src/main/db/schema'
import { DictionaryService } from '../../src/main/dictionary'

const dbs: ReturnType<typeof openDatabase>[] = []
afterEach(() => dbs.splice(0).forEach((db) => db.close()))

function setup() {
  const db = openDatabase()
  dbs.push(db)
  const repo = new LibraryRepo(db)
  return { repo, service: new DictionaryService(repo) }
}

const DICT = JSON.stringify({
  KAT: 'cat',
  'KA/T': 'cat',
  TKOG: 'dog',
  EU: 'I',
  '-T': 'the',
  'S-P': '{^ ^}'
})

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    return (error as { code?: string }).code
  }
  return undefined
}

describe('DictionaryService: loading', () => {
  it('reports the loaded dictionary and how many entries were left out', () => {
    const { service } = setup()
    expect(service.load('main.json', DICT)).toEqual({ name: 'main.json', words: 4, skipped: 1 })
  })

  it('replaces the dictionary on a second load', () => {
    const { service } = setup()
    service.load('a.json', DICT)
    service.load('b.json', JSON.stringify({ SUPB: 'sun' }))
    expect(service.browse('sun', 0, 5).words).toHaveLength(1)
    expect(service.browse('cat', 0, 5)).toEqual({ total: 0, words: [] })
  })

  it('keeps the previous dictionary when a new file is not valid', () => {
    const { service } = setup()
    service.load('a.json', DICT)
    expect(codeOf(() => service.load('bad.json', '{ nope'))).toBe('invalid_dictionary')
    expect(codeOf(() => service.load('list.json', '[]'))).toBe('invalid_dictionary')
    expect(service.browse('cat', 0, 5).words).toHaveLength(1)
  })

  it('refuses to search or add before a dictionary is loaded', () => {
    const { service } = setup()
    expect(codeOf(() => service.browse('', 0, 5))).toBe('no_dictionary')
    expect(codeOf(() => service.addMatching('', null))).toBe('no_dictionary')
    expect(codeOf(() => service.addWords(['cat'], null))).toBe('no_dictionary')
  })
})

describe('DictionaryService: browse', () => {
  it('lists every word alphabetically, ignoring case, with its outlines and the total', () => {
    const { service } = setup()
    service.load('main.json', DICT)
    expect(service.browse('', 0, 10)).toEqual({
      total: 4,
      words: [
        { word: 'cat', outlines: [['KAT'], ['KA', 'T']] },
        { word: 'dog', outlines: [['TKOG']] },
        { word: 'I', outlines: [['EU']] },
        { word: 'the', outlines: [['-T']] }
      ]
    })
  })

  it('pages through the words with offset and limit', () => {
    const { service } = setup()
    service.load('main.json', DICT)
    expect(service.browse('', 1, 2).words.map((w) => w.word)).toEqual(['dog', 'I'])
    expect(service.browse('', 3, 2).words.map((w) => w.word)).toEqual(['the'])
    expect(service.browse('', 9, 2)).toMatchObject({ total: 4, words: [] })
  })

  it('filters to words containing the text, ignoring case, and counts the matches', () => {
    const { service } = setup()
    service.load('main.json', JSON.stringify({ KAT: 'cat', SKAT: 'scat', TKOG: 'dog' }))
    expect(service.browse('  CAT ', 0, 10)).toMatchObject({ total: 2 })
    expect(service.browse('cat', 0, 10).words.map((w) => w.word)).toEqual(['cat', 'scat'])
    expect(service.browse('zzz', 0, 10)).toEqual({ total: 0, words: [] })
  })

  it('bounds how many words one page can return', () => {
    const { service } = setup()
    const keys = ['S-', 'T-', 'K-', 'P-', 'W-', 'H-', 'R-', 'A-', 'O-'] as StenoKey[]
    const entries: Record<string, string> = {}
    for (let mask = 1; mask <= 300; mask++) {
      entries[strokeFromKeys(keys.filter((_, i) => mask & (1 << i)))] = `item${mask}`
    }
    service.load('many.json', JSON.stringify(entries))
    expect(service.browse('', 0, 1000).words).toHaveLength(200) // never more than 200
    expect(service.browse('', 0, 3).words).toHaveLength(3)
    expect(service.browse('', 0, 0).words).toHaveLength(1) // the limit is at least 1
  })
})

describe('DictionaryService: addMatching', () => {
  it('adds every word when the filter is empty', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    expect(service.addMatching('', null)).toEqual({ added: 4, existing: 0, missing: [] })
    expect(repo.listEntries().map((e) => e.word)).toEqual(['cat', 'dog', 'I', 'the'])
  })

  it('adds only the words the filter matches, into the chosen list', () => {
    const { repo, service } = setup()
    service.load('main.json', JSON.stringify({ KAT: 'cat', SKAT: 'scat', TKOG: 'dog' }))
    const list = repo.createList('Cats')
    expect(service.addMatching('cat', list.id)).toEqual({ added: 2, existing: 0, missing: [] })
    expect(repo.listEntries(list.id).map((e) => e.word)).toEqual(['cat', 'scat'])
    expect(repo.listEntries().map((e) => e.word)).toEqual(['cat', 'scat'])
  })

  it('counts words already in the library instead of duplicating them', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    repo.addEntry('cat', [['KA']])
    expect(service.addMatching('', null)).toEqual({ added: 3, existing: 1, missing: [] })
  })

  it('imports a large dictionary in one pass, quickly', () => {
    const { repo, service } = setup()
    const keys = ['S-', 'T-', 'K-', 'P-', 'W-', 'H-', 'R-', 'A-', 'O-', '-E', '-U', '-F', '-R', '-P'] as StenoKey[]
    const entries: Record<string, string> = {}
    for (let mask = 1; mask <= 12_000; mask++) {
      entries[strokeFromKeys(keys.filter((_, i) => mask & (1 << i)))] = `item${mask}`
    }
    service.load('big.json', JSON.stringify(entries))
    const start = performance.now()
    expect(service.addMatching('', null).added).toBe(12_000)
    expect(performance.now() - start).toBeLessThan(3000)
    expect(repo.listEntries()).toHaveLength(12_000)
  })
})

describe('DictionaryService: addWords', () => {
  it('adds the words as entries with the shortest outline preferred', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    expect(service.addWords(['cat', 'dog'], null)).toEqual({ added: 2, existing: 0, missing: [] })
    expect(repo.listEntries().map((e) => [e.word, e.outlines])).toEqual([
      ['cat', [['KAT'], ['KA', 'T']]],
      ['dog', [['TKOG']]]
    ])
  })

  it('puts the added words in the chosen list', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    const list = repo.createList('Starter')
    service.addWords(['cat', 'dog'], list.id)
    expect(repo.listEntries(list.id).map((e) => e.word)).toEqual(['cat', 'dog'])
  })

  it('reports words the dictionary does not have and still adds the rest', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    expect(service.addWords(['cat', 'unicorn', ' '], null)).toEqual({
      added: 1,
      existing: 0,
      missing: ['unicorn']
    })
    expect(repo.listEntries().map((e) => e.word)).toEqual(['cat'])
  })

  it('leaves existing entries alone but still adds them to the chosen list', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    const first = repo.createList('First')
    const second = repo.createList('Second')
    const mine = repo.addEntry('cat', [['KA']], [first.id])
    expect(service.addWords(['cat', 'dog'], second.id)).toEqual({ added: 1, existing: 1, missing: [] })
    const cat = repo.listEntries().find((e) => e.id === mine.id)
    expect(cat?.outlines).toEqual([['KA']])
    expect(cat?.listIds).toEqual([first.id, second.id])
  })

  it('matches ignoring case and stores the dictionary spelling', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    service.addWords(['i', 'Cat'], null)
    expect(repo.listEntries().map((e) => e.word)).toEqual(['cat', 'I'])
  })

  it('is safe to repeat: the second time everything already exists', () => {
    const { service } = setup()
    service.load('main.json', DICT)
    service.addWords(['cat', 'dog'], null)
    expect(service.addWords(['cat', 'dog'], null)).toEqual({ added: 0, existing: 2, missing: [] })
  })

  it('rejects an unknown list before adding anything', () => {
    const { repo, service } = setup()
    service.load('main.json', DICT)
    expect(() => service.addWords(['cat'], 99)).toThrow(LibraryError)
    expect(repo.listEntries()).toEqual([])
  })

  it('does nothing for an empty word list', () => {
    const { service } = setup()
    service.load('main.json', DICT)
    expect(service.addWords([], null)).toEqual({ added: 0, existing: 0, missing: [] })
  })
})
