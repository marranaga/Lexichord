import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db/schema'
import { LibraryError, LibraryRepo } from '../../../src/main/db/repo'
import type { Attempt } from '../../../src/core/quiz/session'
import type { QuizRunInput } from '../../../src/core/quiz/stats'

const open: DatabaseSync[] = []
const dirs: string[] = []
afterEach(() => {
  open.splice(0).forEach((db) => db.isOpen && db.close())
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
})

function setup(path = ':memory:') {
  const db = openDatabase(path)
  open.push(db)
  return { db, repo: new LibraryRepo(db) }
}

const count = (db: DatabaseSync, table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    return error instanceof LibraryError ? error.code : `not a LibraryError: ${String(error)}`
  }
  return undefined
}

describe('entries', () => {
  it('round-trips a word with outlines in order, the first being preferred', () => {
    const { repo } = setup()
    const added = repo.addEntry('cat', [['KAT'], ['KA', 'T']])
    expect(added).toEqual({
      id: expect.any(Number),
      word: 'cat',
      outlines: [['KAT'], ['KA', 'T']],
      listIds: [],
      srs: null,
      isBrief: false
    })
    expect(repo.listEntries()).toEqual([added])
  })

  it('trims the word', () => {
    const { repo } = setup()
    expect(repo.addEntry('  cat ', [['KAT']]).word).toBe('cat')
  })

  it('drops repeated outlines but keeps the first occurrence in place', () => {
    const { repo } = setup()
    expect(repo.addEntry('cat', [['KAT'], ['KA', 'T'], ['KAT']]).outlines).toEqual([
      ['KAT'],
      ['KA', 'T']
    ])
  })

  it('rejects a duplicate word and leaves nothing behind', () => {
    const { db, repo } = setup()
    repo.addEntry('cat', [['KAT']])
    expect(codeOf(() => repo.addEntry('cat', [['KA']]))).toBe('duplicate_word')
    expect(count(db, 'entries')).toBe(1)
    expect(count(db, 'outlines')).toBe(1)
  })

  it('treats words as case-sensitive', () => {
    const { repo } = setup()
    repo.addEntry('Cat', [['KAT']])
    expect(() => repo.addEntry('cat', [['KAT']])).not.toThrow()
  })

  it('rejects an empty word', () => {
    const { repo } = setup()
    expect(codeOf(() => repo.addEntry('   ', [['KAT']]))).toBe('empty_word')
  })

  it('rejects an entry with no outlines', () => {
    const { repo } = setup()
    expect(codeOf(() => repo.addEntry('cat', []))).toBe('no_outlines')
  })

  it('rejects empty, malformed, and non-canonical outlines', () => {
    const { repo } = setup()
    expect(codeOf(() => repo.addEntry('cat', [[]]))).toBe('invalid_outline')
    expect(codeOf(() => repo.addEntry('cat', [['kat']]))).toBe('invalid_outline')
    expect(codeOf(() => repo.addEntry('cat', [['TS']]))).toBe('invalid_outline')
    expect(codeOf(() => repo.addEntry('cat', [['KAT', '']]))).toBe('invalid_outline')
  })

  it('adds an entry to lists in the same step', () => {
    const { repo } = setup()
    const list = repo.createList('Briefs')
    expect(repo.addEntry('cat', [['KAT']], [list.id]).listIds).toEqual([list.id])
  })

  it('updates the word and replaces the outlines, changing which is preferred', () => {
    const { repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT'], ['KA', 'T']])
    const updated = repo.updateEntry(id, { word: 'kitten', outlines: [['KA', 'T'], ['KAT']] })
    expect(updated.word).toBe('kitten')
    expect(updated.outlines).toEqual([['KA', 'T'], ['KAT']])
  })

  it('updates only the fields given', () => {
    const { repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT']])
    expect(repo.updateEntry(id, { word: 'cats' }).outlines).toEqual([['KAT']])
    expect(repo.updateEntry(id, { outlines: [['KA']] }).word).toBe('cats')
  })

  it('rejects an update that collides with another word, changing nothing', () => {
    const { repo } = setup()
    repo.addEntry('cat', [['KAT']])
    const dog = repo.addEntry('dog', [['TKOG']])
    expect(codeOf(() => repo.updateEntry(dog.id, { word: 'cat', outlines: [['KA']] }))).toBe(
      'duplicate_word'
    )
    expect(repo.listEntries().find((e) => e.id === dog.id)).toEqual(dog)
  })

  it('reports not_found for updating or deleting a missing entry', () => {
    const { repo } = setup()
    expect(codeOf(() => repo.updateEntry(99, { word: 'x' }))).toBe('not_found')
    expect(codeOf(() => repo.deleteEntry(99))).toBe('not_found')
  })

  it('deleting an entry removes its outlines, review state, attempts, and memberships', () => {
    const { db, repo } = setup()
    const list = repo.createList('L')
    const { id } = repo.addEntry('cat', [['KAT']], [list.id])
    repo.recordAttempt({ entryId: id, correct: true, revealed: false, elapsedMs: 5 }, new Date())
    repo.deleteEntry(id)
    for (const table of ['entries', 'outlines', 'review_state', 'attempts', 'list_entries']) {
      expect(count(db, table), table).toBe(0)
    }
    expect(repo.listLists()).toHaveLength(1)
  })

  it('lists entries alphabetically, ignoring case', () => {
    const { repo } = setup()
    repo.addEntry('banana', [['PWA']])
    repo.addEntry('Apple', [['AP']])
    repo.addEntry('cherry', [['KHER']])
    expect(repo.listEntries().map((e) => e.word)).toEqual(['Apple', 'banana', 'cherry'])
  })
})

describe('briefs', () => {
  it('stores whether an entry is a brief, and allows a phrase as the "word"', () => {
    const { repo } = setup()
    const brief = repo.addEntry('as soon as possible', [['A', 'SPA']], [], true)
    expect(brief.isBrief).toBe(true)
    expect(brief.word).toBe('as soon as possible')
    expect(repo.addEntry('cat', [['KAT']]).isBrief).toBe(false)
    expect(repo.listEntries().map((e) => [e.word, e.isBrief])).toEqual([
      ['as soon as possible', true],
      ['cat', false]
    ])
  })

  it('changes the flag on update and leaves it alone when the patch does not mention it', () => {
    const { repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT']])
    expect(repo.updateEntry(id, { isBrief: true }).isBrief).toBe(true)
    expect(repo.updateEntry(id, { word: 'kitty' }).isBrief).toBe(true)
    expect(repo.updateEntry(id, { isBrief: false }).isBrief).toBe(false)
  })

  it('limits quiz cards to words or to briefs', () => {
    const { repo } = setup()
    repo.addEntry('cat', [['KAT']])
    repo.addEntry('as soon as possible', [['A', 'SPA']], [], true)
    const words = (kind: 'all' | 'words' | 'briefs') =>
      repo
        .cardsForQuiz(null, new Date('2026-01-01T00:00:00.000Z'), false, 10, kind)
        .map((c) => c.word)
    expect(words('all')).toEqual(['cat', 'as soon as possible'])
    expect(words('words')).toEqual(['cat'])
    expect(words('briefs')).toEqual(['as soon as possible'])
  })

  it('upgrades a database made before briefs existed, keeping its entries as words', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lexichord-'))
    dirs.push(dir)
    const path = join(dir, 'old.db')
    const first = setup(path)
    first.repo.addEntry('cat', [['KAT']])
    first.db.exec('ALTER TABLE entries DROP COLUMN is_brief')
    first.db.exec('DROP TABLE quiz_runs')
    first.db.exec('PRAGMA user_version = 1')
    first.db.close()
    const second = setup(path)
    expect(second.repo.listEntries().map((e) => [e.word, e.isBrief])).toEqual([['cat', false]])
  })
})

describe('lists', () => {
  it('creates, renames, and lists lists by name', () => {
    const { repo } = setup()
    const b = repo.createList('Beta')
    repo.createList('Alpha')
    repo.renameList(b.id, 'Gamma')
    expect(repo.listLists().map((l) => l.name)).toEqual(['Alpha', 'Gamma'])
  })

  it('rejects duplicate list names on create and rename', () => {
    const { repo } = setup()
    repo.createList('Alpha')
    const beta = repo.createList('Beta')
    expect(codeOf(() => repo.createList('Alpha'))).toBe('duplicate_list')
    expect(codeOf(() => repo.renameList(beta.id, 'Alpha'))).toBe('duplicate_list')
  })

  it('rejects an empty list name and a missing list', () => {
    const { repo } = setup()
    expect(codeOf(() => repo.createList('  '))).toBe('empty_name')
    expect(codeOf(() => repo.renameList(42, 'x'))).toBe('not_found')
    expect(codeOf(() => repo.deleteList(42))).toBe('not_found')
  })

  it('deleting a list keeps its entries', () => {
    const { repo } = setup()
    const list = repo.createList('L')
    repo.addEntry('cat', [['KAT']], [list.id])
    repo.deleteList(list.id)
    const [entry] = repo.listEntries()
    expect(entry.word).toBe('cat')
    expect(entry.listIds).toEqual([])
  })

  it('shows an entry under every list it belongs to', () => {
    const { repo } = setup()
    const l1 = repo.createList('One')
    const l2 = repo.createList('Two')
    const { id } = repo.addEntry('cat', [['KAT']])
    repo.setMembership(id, [l1.id, l2.id])
    expect(repo.listEntries(l1.id).map((e) => e.word)).toEqual(['cat'])
    expect(repo.listEntries(l2.id).map((e) => e.word)).toEqual(['cat'])
    expect(repo.listEntries()[0].listIds).toEqual([l1.id, l2.id])
  })

  it('setMembership replaces the previous memberships and rejects unknown lists', () => {
    const { repo } = setup()
    const l1 = repo.createList('One')
    const l2 = repo.createList('Two')
    const { id } = repo.addEntry('cat', [['KAT']], [l1.id])
    repo.setMembership(id, [l2.id])
    expect(repo.listEntries(l1.id)).toEqual([])
    expect(repo.listEntries(l2.id)).toHaveLength(1)
    expect(codeOf(() => repo.setMembership(id, [999]))).toBe('not_found')
    expect(repo.listEntries(l2.id)).toHaveLength(1)
  })
})

describe('quiz cards and attempts', () => {
  const T0 = new Date('2026-01-01T00:00:00.000Z')
  const attempt = (entryId: number, correct: boolean) => ({
    entryId,
    correct,
    revealed: false,
    elapsedMs: 100
  })

  it('schedules after an attempt and exposes the state on the entry', () => {
    const { repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT']])
    repo.recordAttempt(attempt(id, true), T0)
    expect(repo.listEntries()[0].srs).toEqual({
      ease: 2.5,
      intervalDays: 1,
      reps: 1,
      dueAt: '2026-01-02T00:00:00.000Z'
    })
    repo.recordAttempt(attempt(id, true), new Date('2026-01-02T00:00:00.000Z'))
    expect(repo.listEntries()[0].srs).toMatchObject({ reps: 2, intervalDays: 6 })
  })

  it('stores each attempt', () => {
    const { db, repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT']])
    repo.recordAttempt({ entryId: id, correct: false, revealed: true, elapsedMs: 250 }, T0)
    expect(db.prepare('SELECT * FROM attempts').get()).toMatchObject({
      entry_id: id,
      at: T0.toISOString(),
      correct: 0,
      revealed: 1,
      elapsed_ms: 250
    })
  })

  it('rejects an attempt for an entry that no longer exists', () => {
    const { db, repo } = setup()
    expect(codeOf(() => repo.recordAttempt(attempt(7, true), T0))).toBe('not_found')
    expect(count(db, 'attempts')).toBe(0)
  })

  it('rolls back the attempt when scheduling cannot be saved', () => {
    const { db, repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT']])
    db.exec('DROP TABLE review_state')
    expect(() => repo.recordAttempt(attempt(id, true), T0)).toThrow()
    expect(count(db, 'attempts')).toBe(0)
  })

  it('offers new and due entries but not ones due in the future when onlyDue', () => {
    const { repo } = setup()
    const fresh = repo.addEntry('fresh', [['TREFRPB']])
    const done = repo.addEntry('done', [['TKOPB']])
    const overdue = repo.addEntry('overdue', [['OEFRPBLGTS']])
    repo.recordAttempt(attempt(done.id, true), T0)
    repo.recordAttempt(attempt(overdue.id, true), new Date('2025-01-01T00:00:00.000Z'))
    const now = new Date('2026-01-01T12:00:00.000Z')
    const ids = repo.cardsForQuiz(null, now, true, 10).map((c) => c.entryId)
    expect(ids).toEqual([fresh.id, overdue.id])
  })

  it('returns everything when onlyDue is off, shaped as cards', () => {
    const { repo } = setup()
    const { id } = repo.addEntry('cat', [['KAT'], ['KA', 'T']])
    repo.recordAttempt(attempt(id, true), T0)
    expect(repo.cardsForQuiz(null, T0, false, 10)).toEqual([
      { entryId: id, word: 'cat', outlines: [['KAT'], ['KA', 'T']] }
    ])
  })

  it('filters by list and honours the limit', () => {
    const { repo } = setup()
    const list = repo.createList('L')
    repo.addEntry('a', [['A']], [list.id])
    repo.addEntry('b', [['PW']], [list.id])
    repo.addEntry('c', [['KR']])
    expect(repo.cardsForQuiz(list.id, T0, true, 10).map((c) => c.word)).toEqual(['a', 'b'])
    expect(repo.cardsForQuiz(list.id, T0, true, 1)).toHaveLength(1)
    expect(repo.cardsForQuiz(null, T0, true, 10)).toHaveLength(3)
  })
})

describe('settings', () => {
  it('stores, overwrites, and returns null for missing keys', () => {
    const { repo } = setup()
    expect(repo.getSetting('serialPath')).toBeNull()
    repo.setSetting('serialPath', 'COM3')
    repo.setSetting('serialPath', 'COM4')
    expect(repo.getSetting('serialPath')).toBe('COM4')
  })
})

describe('persistence', () => {
  it('keeps data across closing and reopening the database file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lexichord-'))
    dirs.push(dir)
    const path = join(dir, 'lexichord.db')
    const first = setup(path)
    const list = first.repo.createList('L')
    first.repo.addEntry('cat', [['KAT']], [list.id])
    first.db.close()

    const second = setup(path)
    expect(second.repo.listEntries()).toMatchObject([{ word: 'cat', listIds: [list.id] }])
  })

  it('opens an up-to-date database again without re-running migrations', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lexichord-'))
    dirs.push(dir)
    const path = join(dir, 'lexichord.db')
    setup(path).db.close()
    const { db } = setup(path)
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 })
  })
})

describe('quiz runs', () => {
  const run = (over: Partial<QuizRunInput> = {}): QuizRunInput => ({
    startedAt: '2026-01-01T00:00:00.000Z',
    mode: 'timed',
    durationSec: 60,
    listId: null,
    kind: 'all',
    wordsShown: 4,
    correct: 3,
    missed: 1,
    elapsedMs: 30000,
    ...over
  })

  it('upgrades a version-2 database and keeps its data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lexichord-'))
    dirs.push(dir)
    const path = join(dir, 'v2.db')
    const first = setup(path)
    first.repo.addEntry('cat', [['KAT']])
    first.db.exec('DROP TABLE quiz_runs')
    first.db.exec('PRAGMA user_version = 2')
    first.db.close()
    const second = setup(path)
    expect(second.repo.listEntries().map((e) => e.word)).toEqual(['cat'])
    expect(second.repo.listQuizRuns()).toEqual([])
    expect(second.db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 })
  })

  it('computes score and perMinute, and the first run of a duration is not a best', () => {
    const { repo } = setup()
    const saved = repo.saveQuizRun(run())
    expect(saved.isBest).toBe(false)
    expect(saved.run).toMatchObject({ score: 2.25, perMinute: 6, correct: 3, missed: 1 })
  })

  it('marks a run best only when strictly higher than every earlier run of that duration', () => {
    const { repo } = setup()
    repo.saveQuizRun(run())
    expect(repo.saveQuizRun(run({ correct: 5, missed: 0, wordsShown: 5 })).isBest).toBe(true)
    expect(repo.saveQuizRun(run({ correct: 5, missed: 0, wordsShown: 5 })).isBest).toBe(false)
    expect(
      repo.saveQuizRun(run({ durationSec: 300, correct: 50, missed: 0, wordsShown: 50 })).isBest
    ).toBe(false)
  })

  it('lists runs newest first', () => {
    const { repo } = setup()
    repo.saveQuizRun(
      run({ startedAt: '2026-01-01T00:00:00.000Z', correct: 1, missed: 0, wordsShown: 1 })
    )
    repo.saveQuizRun(run({ startedAt: '2026-01-02T00:00:00.000Z' }))
    expect(repo.listQuizRuns().map((r) => r.startedAt)).toEqual([
      '2026-01-02T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z'
    ])
  })

  it('still lists an old best score after more than 500 newer runs', () => {
    const { repo } = setup()
    repo.saveQuizRun(run({ startedAt: '2025-01-01T00:00:00.000Z', correct: 99, missed: 0, wordsShown: 99 }))
    repo.batch(() => {
      for (let i = 0; i < 501; i++) repo.saveQuizRun(run())
    })
    const runs = repo.listQuizRuns()
    expect(runs.some((r) => r.score === 99)).toBe(true)
    expect(runs.at(-1)?.score).toBe(99) // still newest first
  })

  it('keeps a run with a null list after its list is deleted', () => {
    const { repo } = setup()
    const list = repo.createList('Common')
    repo.saveQuizRun(run({ listId: list.id }))
    repo.deleteList(list.id)
    expect(repo.listQuizRuns()[0].listId).toBeNull()
  })

  it('rejects a run with no words or negative counts', () => {
    const { repo } = setup()
    expect(codeOf(() => repo.saveQuizRun(run({ wordsShown: 0, correct: 0, missed: 0 })))).toBe(
      'invalid_run'
    )
    expect(codeOf(() => repo.saveQuizRun(run({ missed: -1 })))).toBe('invalid_run')
    expect(repo.listQuizRuns()).toEqual([])
  })
})

describe('word stats', () => {
  const at = (day: number): Date => new Date(`2026-01-0${day}T00:00:00.000Z`)
  const attempt = (entryId: number, correct: boolean): Attempt => ({
    entryId,
    correct,
    revealed: false,
    elapsedMs: 100
  })

  it('counts attempts and accuracy per entry and leaves out untested entries', () => {
    const { repo } = setup()
    const cat = repo.addEntry('cat', [['KAT']])
    repo.addEntry('dog', [['TKOG']])
    repo.recordAttempt(attempt(cat.id, true), at(1))
    repo.recordAttempt(attempt(cat.id, false), at(2))
    repo.recordAttempt(attempt(cat.id, true), at(3))
    const stats = repo.wordStats()
    expect(stats).toHaveLength(1)
    expect(stats[0]).toMatchObject({ entryId: cat.id, word: 'cat', attempts: 3, correct: 2 })
    expect(stats[0].accuracy).toBeCloseTo(2 / 3)
    expect(stats[0].lastTestedAt).toBe(at(3).toISOString())
  })

  it('drops a deleted entry', () => {
    const { repo } = setup()
    const cat = repo.addEntry('cat', [['KAT']])
    repo.recordAttempt(attempt(cat.id, true), at(1))
    repo.deleteEntry(cat.id)
    expect(repo.wordStats()).toEqual([])
  })
})
