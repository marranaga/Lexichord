import type { Entry, EntryKind, List } from '../core/library/types'
import type { DictWord } from '../core/io/plover'
import type { Attempt, Card } from '../core/quiz/session'
import type { QuizRun, QuizRunInput, SavedQuizRun, WordStat } from '../core/quiz/stats'
import type { Outline, Stroke } from '../core/steno/keys'
import type { DeviceStatus } from '../core/steno/source'

/** Every call from the renderer returns one of these; errors never reject across the bridge. */
export type Result<T> = { ok: true; value: T } | { ok: false; code: string; message: string }

export interface PortInfo {
  path: string
  label: string
}

export interface DeviceState {
  path: string | null
  status: DeviceStatus
  detail?: string
}

/** What an import did. `errors` are rows that could not be read, with their line numbers. */
export interface ImportSummary {
  added: number
  /** Words that were already in the library; their outlines are left as they were. */
  skipped: number
  /** Of those, how many were put into a list named in the file. */
  addedToLists: number
  listsCreated: number
  errors: { line: number; message: string }[]
}

/** A Plover dictionary held by the main process. */
export interface DictionaryInfo {
  name: string
  /** Distinct words kept. */
  words: number
  /** Dictionary entries left out because they are commands, suffixes, or unreadable. */
  skipped: number
}

/** One page of dictionary words, with how many words matched in all. */
export interface DictionaryPage {
  total: number
  words: DictWord[]
}

export interface DictionaryAddSummary {
  added: number
  /** Words that were already in the library (left as they were). */
  existing: number
  /** Requested words the dictionary does not contain. */
  missing: string[]
}

export interface EntryPatch {
  word?: string
  outlines?: Outline[]
  isBrief?: boolean
}

export interface LexichordHandlers {
  addEntry(
    word: string,
    outlines: Outline[],
    listIds?: number[],
    isBrief?: boolean
  ): Promise<Result<Entry>>
  updateEntry(id: number, patch: EntryPatch): Promise<Result<Entry>>
  deleteEntry(id: number): Promise<Result<void>>
  listEntries(listId?: number): Promise<Result<Entry[]>>
  listLists(): Promise<Result<List[]>>
  createList(name: string): Promise<Result<List>>
  renameList(id: number, name: string): Promise<Result<void>>
  deleteList(id: number): Promise<Result<void>>
  setMembership(entryId: number, listIds: number[]): Promise<Result<void>>
  cardsForQuiz(
    listId: number | null,
    onlyDue: boolean,
    limit: number,
    kind?: EntryKind
  ): Promise<Result<Card[]>>
  recordAttempt(attempt: Attempt): Promise<Result<void>>
  /** Saves a finished quiz run; a run with no words is refused (`invalid_run`). */
  saveQuizRun(run: QuizRunInput): Promise<Result<SavedQuizRun>>
  /** Newest first: the latest 500 runs, plus the ten best of each duration. */
  listQuizRuns(): Promise<Result<QuizRun[]>>
  /** Attempts and accuracy for every entry that has been tested at least once. */
  wordStats(): Promise<Result<WordStat[]>>
  /** Opens a file dialog and imports the chosen CSV; the value is null if the user cancels. */
  importCsvFile(): Promise<Result<ImportSummary | null>>
  /** Saves a list (or the whole library for null) as CSV through a save dialog. */
  exportCsvFile(listId: number | null): Promise<Result<{ saved: boolean }>>
  /** Opens a file dialog and loads a Plover JSON dictionary; null if the user cancels. */
  ploverLoad(): Promise<Result<DictionaryInfo | null>>
  /** A page of the loaded dictionary's words containing the query (all if blank); `limit` is capped at 200. */
  ploverBrowse(query: string, offset: number, limit: number): Promise<Result<DictionaryPage>>
  /** Adds every word the query matches (the whole dictionary if blank), optionally into a list. */
  ploverAddMatching(query: string, listId: number | null): Promise<Result<DictionaryAddSummary>>
  /** Adds words from the loaded dictionary, optionally into a list. */
  ploverAddWords(words: string[], listId: number | null): Promise<Result<DictionaryAddSummary>>
  devicePorts(): Promise<Result<PortInfo[]>>
  deviceState(): Promise<Result<DeviceState>>
  deviceSelect(path: string): Promise<Result<void>>
}

/** Exposed to the renderer as `window.lexichord`. */
export interface LexichordApi extends LexichordHandlers {
  onStroke(cb: (stroke: Stroke) => void): () => void
  onStatus(cb: (status: DeviceStatus, detail?: string) => void): () => void
}

// Typed as a Record so adding a handler without listing it here fails to compile.
const HANDLER_SET: Record<keyof LexichordHandlers, true> = {
  addEntry: true,
  updateEntry: true,
  deleteEntry: true,
  listEntries: true,
  listLists: true,
  createList: true,
  renameList: true,
  deleteList: true,
  setMembership: true,
  cardsForQuiz: true,
  recordAttempt: true,
  saveQuizRun: true,
  listQuizRuns: true,
  wordStats: true,
  importCsvFile: true,
  exportCsvFile: true,
  ploverLoad: true,
  ploverBrowse: true,
  ploverAddMatching: true,
  ploverAddWords: true,
  devicePorts: true,
  deviceState: true,
  deviceSelect: true
}
export const HANDLER_NAMES = Object.keys(HANDLER_SET) as (keyof LexichordHandlers)[]

export const ipcChannel = (name: keyof LexichordHandlers): string => `lexichord:${name}`
export const EVENT_STROKE = 'lexichord:stroke'
export const EVENT_STATUS = 'lexichord:status'
