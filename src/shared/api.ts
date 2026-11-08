import type { Entry, List } from '../core/library/types'
import type { Attempt, Card } from '../core/quiz/session'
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

export interface EntryPatch {
  word?: string
  outlines?: Outline[]
}

export interface LexichordHandlers {
  addEntry(word: string, outlines: Outline[], listIds?: number[]): Promise<Result<Entry>>
  updateEntry(id: number, patch: EntryPatch): Promise<Result<Entry>>
  deleteEntry(id: number): Promise<Result<void>>
  listEntries(listId?: number): Promise<Result<Entry[]>>
  listLists(): Promise<Result<List[]>>
  createList(name: string): Promise<Result<List>>
  renameList(id: number, name: string): Promise<Result<void>>
  deleteList(id: number): Promise<Result<void>>
  setMembership(entryId: number, listIds: number[]): Promise<Result<void>>
  cardsForQuiz(listId: number | null, onlyDue: boolean, limit: number): Promise<Result<Card[]>>
  recordAttempt(attempt: Attempt): Promise<Result<void>>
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
  devicePorts: true,
  deviceState: true,
  deviceSelect: true
}
export const HANDLER_NAMES = Object.keys(HANDLER_SET) as (keyof LexichordHandlers)[]

export const ipcChannel = (name: keyof LexichordHandlers): string => `lexichord:${name}`
export const EVENT_STROKE = 'lexichord:stroke'
export const EVENT_STATUS = 'lexichord:status'
