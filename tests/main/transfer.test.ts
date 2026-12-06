import { afterEach, describe, expect, it } from 'vitest'
import { parseCsv } from '../../src/core/io/csv'
import { LibraryError, LibraryRepo } from '../../src/main/db/repo'
import { openDatabase } from '../../src/main/db/schema'
import { exportCsvText, importCsvText } from '../../src/main/transfer'

const dbs: ReturnType<typeof openDatabase>[] = []
afterEach(() => dbs.splice(0).forEach((db) => db.close()))

function repoWith() {
  const db = openDatabase()
  dbs.push(db)
  return new LibraryRepo(db)
}

/** The library as comparable plain data: word, outlines, and list names. */
function snapshot(repo: LibraryRepo) {
  const names = new Map(repo.listLists().map((l) => [l.id, l.name]))
  return repo.listEntries().map((e) => ({
    word: e.word,
    outlines: e.outlines,
    lists: e.listIds.map((id) => names.get(id)).sort()
  }))
}

describe('exportCsvText', () => {
  it('writes one row per list membership, and one row with no list for loose entries', () => {
    const repo = repoWith()
    const briefs = repo.createList('Briefs')
    const theory = repo.createList('Theory')
    repo.addEntry('cat', [['KAT'], ['KA', 'T']], [briefs.id, theory.id])
    repo.addEntry('dog', [['TKOG']])
    const { rows } = parseCsv(exportCsvText(repo, null))
    expect(rows.map(({ word, list }) => [word, list])).toEqual([
      ['cat', 'Briefs'],
      ['cat', 'Theory'],
      ['dog', '']
    ])
    expect(rows[0].outlines).toEqual([['KAT'], ['KA', 'T']])
  })

  it('exports only the chosen list, tagging every row with its name', () => {
    const repo = repoWith()
    const briefs = repo.createList('Briefs')
    repo.addEntry('cat', [['KAT']], [briefs.id])
    repo.addEntry('dog', [['TKOG']])
    const { rows } = parseCsv(exportCsvText(repo, briefs.id))
    expect(rows.map(({ word, list }) => [word, list])).toEqual([['cat', 'Briefs']])
  })

  it('reports an unknown list', () => {
    const repo = repoWith()
    expect(() => exportCsvText(repo, 99)).toThrow(LibraryError)
  })
})

describe('briefs through CSV', () => {
  it('exports and re-imports the brief flag', () => {
    const source = repoWith()
    source.addEntry('as soon as possible', [['A', 'SPA']], [], true)
    source.addEntry('cat', [['KAT']])
    const target = repoWith()
    importCsvText(target, exportCsvText(source, null))
    expect(target.listEntries().map((e) => [e.word, e.isBrief])).toEqual([
      ['as soon as possible', true],
      ['cat', false]
    ])
  })
})

describe('importCsvText', () => {
  it('adds entries, creates the lists they name, and puts a word in every list it appears under', () => {
    const repo = repoWith()
    const summary = importCsvText(
      repo,
      'word,outlines,list\ncat,KAT,A\ncat,KAT,B\ndog,TKOG,\n'
    )
    expect(summary).toEqual({ added: 2, skipped: 0, addedToLists: 0, listsCreated: 2, errors: [] })
    expect(snapshot(repo)).toEqual([
      { word: 'cat', outlines: [['KAT']], lists: ['A', 'B'] },
      { word: 'dog', outlines: [['TKOG']], lists: [] }
    ])
  })

  it('leaves the outlines of words already in the library alone', () => {
    const repo = repoWith()
    repo.addEntry('cat', [['KA']])
    const summary = importCsvText(repo, 'word,outlines,list\ncat,KAT,\n')
    expect(summary).toEqual({ added: 0, skipped: 1, addedToLists: 0, listsCreated: 0, errors: [] })
    expect(snapshot(repo)).toEqual([{ word: 'cat', outlines: [['KA']], lists: [] }])
  })

  it('puts words you already have into the lists the file names, so a shared list arrives complete', () => {
    const repo = repoWith()
    const mine = repo.createList('Mine')
    repo.addEntry('cat', [['KA']], [mine.id])
    repo.addEntry('dog', [['TKOG']])
    const summary = importCsvText(
      repo,
      'word,outlines,list\ncat,KAT,Week 3\ndog,TKOG,Week 3\nsun,SUPB,Week 3\n'
    )
    expect(summary).toEqual({
      added: 1,
      skipped: 2,
      addedToLists: 2,
      listsCreated: 1,
      errors: []
    })
    expect(snapshot(repo)).toEqual([
      { word: 'cat', outlines: [['KA']], lists: ['Mine', 'Week 3'] },
      { word: 'dog', outlines: [['TKOG']], lists: ['Week 3'] },
      { word: 'sun', outlines: [['SUPB']], lists: ['Week 3'] }
    ])
  })

  it('reuses an existing list of the same name', () => {
    const repo = repoWith()
    const existing = repo.createList('Briefs')
    const summary = importCsvText(repo, 'word,outlines,list\ncat,KAT,Briefs\n')
    expect(summary.listsCreated).toBe(0)
    expect(repo.listEntries(existing.id).map((e) => e.word)).toEqual(['cat'])
  })

  it('imports the good rows and reports the bad ones with their line numbers', () => {
    const repo = repoWith()
    const summary = importCsvText(repo, 'word,outlines,list\ncat,KAT,\ndog,kat,\nsun,SUPB,\n')
    expect(summary.added).toBe(2)
    expect(summary.errors).toEqual([{ line: 3, message: expect.stringContaining('"kat"') }])
  })

  it('does nothing for an empty file and explains a file with no header', () => {
    const repo = repoWith()
    expect(importCsvText(repo, '')).toEqual({
      added: 0,
      skipped: 0,
      addedToLists: 0,
      listsCreated: 0,
      errors: []
    })
    const bad = importCsvText(repo, 'cat,KAT\n')
    expect(bad.added).toBe(0)
    expect(bad.errors).toHaveLength(1)
  })

  it('is safe to run twice: the second import only skips', () => {
    const repo = repoWith()
    const text = 'word,outlines,list\ncat,KAT,A\ndog,TKOG,\n'
    importCsvText(repo, text)
    expect(importCsvText(repo, text)).toEqual({
      added: 0,
      skipped: 2,
      addedToLists: 0,
      listsCreated: 0,
      errors: []
    })
  })

  it('reproduces a library exactly after an export and an import into an empty one', () => {
    const source = repoWith()
    const a = source.createList('List, with comma')
    const b = source.createList('Second')
    source.addEntry('say "hi"', [['SAEU'], ['SAEU', 'HAOEU']], [a.id, b.id])
    source.addEntry('café', [['KAFPBLG']], [b.id])
    source.addEntry('-ing', [['-G']])
    source.addEntry('two\nlines', [['TWO']], [a.id])

    const target = repoWith()
    const summary = importCsvText(target, exportCsvText(source, null))
    expect(summary).toMatchObject({ added: 4, skipped: 0, errors: [] })
    expect(snapshot(target)).toEqual(snapshot(source))
  })
})
