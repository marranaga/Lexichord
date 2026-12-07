import type { DatabaseSync } from 'node:sqlite'
import type { Entry, EntryKind, List } from '../../core/library/types'
import type { Attempt, Card } from '../../core/quiz/session'
import {
  perMinute,
  score,
  type QuizRun,
  type QuizRunInput,
  type SavedQuizRun,
  type WordStat
} from '../../core/quiz/stats'
import { schedule, type SrsState } from '../../core/srs/scheduler'
import { formatOutline, parseOutline, parseStroke, type Outline } from '../../core/steno/keys'

export type LibraryErrorCode =
  | 'duplicate_word'
  | 'empty_word'
  | 'no_outlines'
  | 'invalid_outline'
  | 'duplicate_list'
  | 'empty_name'
  | 'not_found'
  | 'invalid_run'

export class LibraryError extends Error {
  constructor(
    readonly code: LibraryErrorCode,
    message: string = code
  ) {
    super(message)
    this.name = 'LibraryError'
  }
}

export type { Entry, List }

interface EntryRow {
  id: number
  word: string
  is_brief: number
  ease: number | null
  interval_days: number
  reps: number
  due_at: string | null
}

const ENTRY_SELECT = `
  SELECT e.id, e.word, e.is_brief, r.ease, r.interval_days, r.reps, r.due_at
  FROM entries e LEFT JOIN review_state r ON r.entry_id = e.id`

function cleanWord(word: string): string {
  const trimmed = word.trim()
  if (trimmed === '') throw new LibraryError('empty_word', 'A word is required')
  return trimmed
}

function cleanOutlines(outlines: readonly Outline[]): Outline[] {
  if (outlines.length === 0) throw new LibraryError('no_outlines', 'An entry needs an outline')
  const seen = new Set<string>()
  const clean: Outline[] = []
  for (const outline of outlines) {
    const canonical = outline.length > 0 && outline.every((s) => parseStroke(s) === s)
    if (!canonical) {
      throw new LibraryError('invalid_outline', `Not a valid outline: "${formatOutline(outline)}"`)
    }
    const text = formatOutline(outline)
    if (!seen.has(text)) {
      seen.add(text)
      clean.push(outline)
    }
  }
  return clean
}

function cleanListName(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '') throw new LibraryError('empty_name', 'A list name is required')
  return trimmed
}

export class LibraryRepo {
  constructor(private readonly db: DatabaseSync) {}

  addEntry(word: string, outlines: Outline[], listIds: number[] = [], isBrief = false): Entry {
    const w = cleanWord(word)
    const clean = cleanOutlines(outlines)
    return this.tx(() => {
      if (this.wordTaken(w)) throw new LibraryError('duplicate_word', `"${w}" is already in the library`)
      const id = Number(
        this.db
          .prepare('INSERT INTO entries (word, is_brief) VALUES (?, ?)')
          .run(w, isBrief ? 1 : 0).lastInsertRowid
      )
      this.writeOutlines(id, clean)
      this.writeMembership(id, listIds)
      return this.load(id)
    })
  }

  updateEntry(id: number, patch: { word?: string; outlines?: Outline[]; isBrief?: boolean }): Entry {
    const word = patch.word === undefined ? undefined : cleanWord(patch.word)
    const outlines = patch.outlines === undefined ? undefined : cleanOutlines(patch.outlines)
    return this.tx(() => {
      this.requireEntry(id)
      if (word !== undefined) {
        if (this.wordTaken(word, id)) {
          throw new LibraryError('duplicate_word', `"${word}" is already in the library`)
        }
        this.db.prepare('UPDATE entries SET word = ? WHERE id = ?').run(word, id)
      }
      if (patch.isBrief !== undefined) {
        this.db.prepare('UPDATE entries SET is_brief = ? WHERE id = ?').run(patch.isBrief ? 1 : 0, id)
      }
      if (outlines !== undefined) {
        this.db.prepare('DELETE FROM outlines WHERE entry_id = ?').run(id)
        this.writeOutlines(id, outlines)
      }
      return this.load(id)
    })
  }

  deleteEntry(id: number): void {
    const { changes } = this.db.prepare('DELETE FROM entries WHERE id = ?').run(id)
    if (changes === 0) throw new LibraryError('not_found', 'No such entry')
  }

  listEntries(listId?: number): Entry[] {
    const order = 'ORDER BY e.word COLLATE NOCASE, e.word'
    const rows =
      listId === undefined
        ? this.db.prepare(`${ENTRY_SELECT} ${order}`).all()
        : this.db
            .prepare(
              `${ENTRY_SELECT} WHERE e.id IN (SELECT entry_id FROM list_entries WHERE list_id = ?) ${order}`
            )
            .all(listId)
    return (rows as unknown as EntryRow[]).map((row) => this.toEntry(row))
  }

  listLists(): List[] {
    return this.db
      .prepare('SELECT id, name FROM lists ORDER BY name COLLATE NOCASE, name')
      .all() as unknown as List[]
  }

  createList(name: string): List {
    const n = cleanListName(name)
    return this.tx(() => {
      if (this.listNameTaken(n)) throw new LibraryError('duplicate_list', `List "${n}" already exists`)
      const id = Number(this.db.prepare('INSERT INTO lists (name) VALUES (?)').run(n).lastInsertRowid)
      return { id, name: n }
    })
  }

  renameList(id: number, name: string): void {
    const n = cleanListName(name)
    this.tx(() => {
      this.requireList(id)
      if (this.listNameTaken(n, id)) throw new LibraryError('duplicate_list', `List "${n}" already exists`)
      this.db.prepare('UPDATE lists SET name = ? WHERE id = ?').run(n, id)
    })
  }

  deleteList(id: number): void {
    const { changes } = this.db.prepare('DELETE FROM lists WHERE id = ?').run(id)
    if (changes === 0) throw new LibraryError('not_found', 'No such list')
  }

  setMembership(entryId: number, listIds: number[]): void {
    this.tx(() => {
      this.requireEntry(entryId)
      this.writeMembership(entryId, listIds, true)
    })
  }

  /** New entries come first, then the longest overdue. */
  cardsForQuiz(
    listId: number | null,
    now: Date,
    onlyDue: boolean,
    limit: number,
    kind: EntryKind = 'all'
  ): Card[] {
    const rows = this.db
      .prepare(
        `SELECT e.id, e.word
         FROM entries e LEFT JOIN review_state r ON r.entry_id = e.id
         WHERE (? IS NULL OR e.id IN (SELECT entry_id FROM list_entries WHERE list_id = ?))
           AND (? = 0 OR r.entry_id IS NULL OR r.due_at <= ?)
           AND (? = 'all' OR e.is_brief = (? = 'briefs'))
         ORDER BY r.due_at IS NOT NULL, r.due_at, e.id
         LIMIT ?`
      )
      .all(listId, listId, onlyDue ? 1 : 0, now.toISOString(), kind, kind, limit) as unknown as {
      id: number
      word: string
    }[]
    return rows.map((row) => ({
      entryId: row.id,
      word: row.word,
      outlines: this.readOutlines(row.id)
    }))
  }

  /** Stores the attempt and the entry's new review schedule together or not at all. */
  recordAttempt(attempt: Attempt, at: Date): void {
    this.tx(() => {
      this.requireEntry(attempt.entryId)
      this.db
        .prepare(
          'INSERT INTO attempts (entry_id, at, correct, revealed, elapsed_ms) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          attempt.entryId,
          at.toISOString(),
          attempt.correct ? 1 : 0,
          attempt.revealed ? 1 : 0,
          Math.round(attempt.elapsedMs)
        )
      const prev = this.readSrs(attempt.entryId)
      const next = schedule(prev, attempt.correct, at)
      this.db
        .prepare(
          `INSERT INTO review_state (entry_id, ease, interval_days, reps, due_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (entry_id) DO UPDATE SET
             ease = excluded.ease, interval_days = excluded.interval_days,
             reps = excluded.reps, due_at = excluded.due_at`
        )
        .run(attempt.entryId, next.ease, next.intervalDays, next.reps, next.dueAt)
    })
  }

  /** Stores a finished quiz run with its computed score; `isBest` says it beat every earlier run of the same duration. */
  saveQuizRun(input: QuizRunInput): SavedQuizRun {
    const counts = [input.wordsShown, input.correct, input.missed, input.elapsedMs]
    if (input.wordsShown < 1 || counts.some((n) => !Number.isFinite(n) || n < 0)) {
      throw new LibraryError(
        'invalid_run',
        'A quiz run needs at least one word and no negative counts'
      )
    }
    return this.tx(() => {
      const runScore = score(input.correct, input.missed)
      const rate = perMinute(input.correct, input.elapsedMs)
      const previous =
        input.durationSec === null
          ? null
          : (
              this.db
                .prepare('SELECT MAX(score) AS best FROM quiz_runs WHERE duration_sec = ?')
                .get(input.durationSec) as { best: number | null }
            ).best
      const { lastInsertRowid } = this.db
        .prepare(
          `INSERT INTO quiz_runs (started_at, mode, duration_sec, list_id, kind, words_shown,
             correct, missed, score, per_minute, elapsed_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.startedAt,
          input.mode,
          input.durationSec,
          input.listId,
          input.kind,
          input.wordsShown,
          input.correct,
          input.missed,
          runScore,
          rate,
          Math.round(input.elapsedMs)
        )
      const run: QuizRun = {
        ...input,
        id: Number(lastInsertRowid),
        score: runScore,
        perMinute: rate
      }
      return { run, isBest: previous !== null && runScore > previous }
    })
  }

  /** Newest first: the latest 500 runs, plus the ten best of each duration however old. */
  listQuizRuns(): QuizRun[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM quiz_runs
         WHERE id IN (SELECT id FROM quiz_runs ORDER BY started_at DESC, id DESC LIMIT 500)
            OR id IN (
              SELECT id FROM (
                SELECT id, ROW_NUMBER() OVER (
                  PARTITION BY duration_sec ORDER BY score DESC, started_at DESC, id DESC
                ) AS place
                FROM quiz_runs WHERE duration_sec IS NOT NULL
              ) WHERE place <= 10
            )
         ORDER BY started_at DESC, id DESC`
      )
      .all() as unknown as {
      id: number
      started_at: string
      mode: QuizRun['mode']
      duration_sec: number | null
      list_id: number | null
      kind: QuizRun['kind']
      words_shown: number
      correct: number
      missed: number
      score: number
      per_minute: number
      elapsed_ms: number
    }[]
    return rows.map((r) => ({
      id: r.id,
      startedAt: r.started_at,
      mode: r.mode,
      durationSec: r.duration_sec,
      listId: r.list_id,
      kind: r.kind,
      wordsShown: r.words_shown,
      correct: r.correct,
      missed: r.missed,
      score: r.score,
      perMinute: r.per_minute,
      elapsedMs: r.elapsed_ms
    }))
  }

  /** Every entry tested at least once, with its attempt count and accuracy. */
  wordStats(): WordStat[] {
    const rows = this.db
      .prepare(
        `SELECT e.id, e.word, COUNT(*) AS attempts, SUM(a.correct) AS correct, MAX(a.at) AS last_at
         FROM attempts a JOIN entries e ON e.id = a.entry_id
         GROUP BY e.id ORDER BY e.word`
      )
      .all() as unknown as {
      id: number
      word: string
      attempts: number
      correct: number
      last_at: string
    }[]
    return rows.map((r) => ({
      entryId: r.id,
      word: r.word,
      attempts: r.attempts,
      correct: r.correct,
      accuracy: r.correct / r.attempts,
      lastTestedAt: r.last_at
    }))
  }

  getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  setSetting(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
      )
      .run(key, value)
  }

  /** Runs `fn` as one transaction, so a bulk change is atomic and pays for one commit, not one per row. */
  batch<T>(fn: () => T): T {
    return this.tx(fn)
  }

  private txDepth = 0

  /** Nested calls join the outer transaction. */
  private tx<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn()
    this.db.exec('BEGIN')
    this.txDepth++
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    } finally {
      this.txDepth--
    }
  }

  private wordTaken(word: string, exceptId = -1): boolean {
    return this.db.prepare('SELECT 1 FROM entries WHERE word = ? AND id != ?').get(word, exceptId) !== undefined
  }

  private listNameTaken(name: string, exceptId = -1): boolean {
    return this.db.prepare('SELECT 1 FROM lists WHERE name = ? AND id != ?').get(name, exceptId) !== undefined
  }

  private requireEntry(id: number): void {
    if (this.db.prepare('SELECT 1 FROM entries WHERE id = ?').get(id) === undefined) {
      throw new LibraryError('not_found', 'No such entry')
    }
  }

  private requireList(id: number): void {
    if (this.db.prepare('SELECT 1 FROM lists WHERE id = ?').get(id) === undefined) {
      throw new LibraryError('not_found', 'No such list')
    }
  }

  private writeOutlines(entryId: number, outlines: Outline[]): void {
    const insert = this.db.prepare('INSERT INTO outlines (entry_id, position, outline) VALUES (?, ?, ?)')
    outlines.forEach((outline, position) => insert.run(entryId, position, formatOutline(outline)))
  }

  private writeMembership(entryId: number, listIds: number[], replace = false): void {
    const unique = [...new Set(listIds)]
    unique.forEach((id) => this.requireList(id))
    if (replace) this.db.prepare('DELETE FROM list_entries WHERE entry_id = ?').run(entryId)
    const insert = this.db.prepare('INSERT INTO list_entries (list_id, entry_id) VALUES (?, ?)')
    unique.forEach((id) => insert.run(id, entryId))
  }

  private readOutlines(entryId: number): Outline[] {
    const rows = this.db
      .prepare('SELECT outline FROM outlines WHERE entry_id = ? ORDER BY position')
      .all(entryId) as unknown as { outline: string }[]
    return rows.map((row) => parseOutline(row.outline) as Outline)
  }

  private readSrs(entryId: number): SrsState | null {
    const row = this.db
      .prepare('SELECT ease, interval_days, reps, due_at FROM review_state WHERE entry_id = ?')
      .get(entryId) as
      | { ease: number; interval_days: number; reps: number; due_at: string }
      | undefined
    return row
      ? { ease: row.ease, intervalDays: row.interval_days, reps: row.reps, dueAt: row.due_at }
      : null
  }

  private load(id: number): Entry {
    return this.toEntry(this.db.prepare(`${ENTRY_SELECT} WHERE e.id = ?`).get(id) as unknown as EntryRow)
  }

  private toEntry(row: EntryRow): Entry {
    const listIds = this.db
      .prepare('SELECT list_id FROM list_entries WHERE entry_id = ? ORDER BY list_id')
      .all(row.id) as unknown as { list_id: number }[]
    return {
      id: row.id,
      word: row.word,
      outlines: this.readOutlines(row.id),
      listIds: listIds.map((r) => r.list_id),
      isBrief: row.is_brief === 1,
      srs:
        row.ease === null || row.due_at === null
          ? null
          : { ease: row.ease, intervalDays: row.interval_days, reps: row.reps, dueAt: row.due_at }
    }
  }
}
