import type { IpcMain } from 'electron'
import {
  HANDLER_NAMES,
  ipcChannel,
  type DeviceState,
  type LexichordHandlers,
  type PortInfo,
  type Result
} from '../shared/api'
import type { LibraryRepo } from './db/repo'
import { DictionaryService } from './dictionary'
import { exportCsvText, importCsvText } from './transfer'

export interface DeviceController {
  ports(): Promise<PortInfo[]>
  state(): DeviceState
  select(path: string): Promise<void>
}

/** Native file dialogs, injected so the handlers can be tested without Electron. */
export interface FileDialogs {
  /** Lets the user pick a file and returns its text, or null if they cancel. */
  openText(): Promise<string | null>
  /** Lets the user pick a JSON file and returns its name and text, or null if they cancel. */
  openJson(): Promise<{ name: string; text: string } | null>
  /** Lets the user choose where to save; resolves false if they cancel. */
  saveText(defaultName: string, text: string): Promise<boolean>
}

export interface IpcDeps {
  repo: LibraryRepo
  device: DeviceController
  files: FileDialogs
  now: () => Date
}

function exportFileName(listName: string | null): string {
  if (listName === null) return 'lexichord-library.csv'
  const safe = listName.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '')
  return `lexichord-${safe || 'list'}.csv`
}

// Domain errors carry lower_snake codes (duplicate_word, invalid_port); Node system errors are
// UPPER_CASE (ENOENT, ERR_...), so those fall through to 'internal'.
const DOMAIN_CODE = /^[a-z][a-z_]*$/

async function guard<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    const message = error instanceof Error ? error.message : String(error)
    if (typeof code === 'string' && DOMAIN_CODE.test(code)) return { ok: false, code, message }
    console.error(error)
    return { ok: false, code: 'internal', message }
  }
}

export function createHandlers({ repo, device, files, now }: IpcDeps): LexichordHandlers {
  const dictionary = new DictionaryService(repo)
  return {
    addEntry: (word, outlines, listIds, isBrief) =>
      guard(() => repo.addEntry(word, outlines, listIds, isBrief)),
    updateEntry: (id, patch) => guard(() => repo.updateEntry(id, patch)),
    deleteEntry: (id) => guard(() => repo.deleteEntry(id)),
    listEntries: (listId) => guard(() => repo.listEntries(listId)),
    listLists: () => guard(() => repo.listLists()),
    createList: (name) => guard(() => repo.createList(name)),
    renameList: (id, name) => guard(() => repo.renameList(id, name)),
    deleteList: (id) => guard(() => repo.deleteList(id)),
    setMembership: (entryId, listIds) => guard(() => repo.setMembership(entryId, listIds)),
    cardsForQuiz: (listId, onlyDue, limit, kind) =>
      guard(() => repo.cardsForQuiz(listId, now(), onlyDue, limit, kind)),
    recordAttempt: (attempt) => guard(() => repo.recordAttempt(attempt, now())),
    saveQuizRun: (run) => guard(() => repo.saveQuizRun(run)),
    listQuizRuns: () => guard(() => repo.listQuizRuns()),
    wordStats: () => guard(() => repo.wordStats()),
    importCsvFile: () =>
      guard(async () => {
        const text = await files.openText()
        return text === null ? null : importCsvText(repo, text)
      }),
    exportCsvFile: (listId) =>
      guard(async () => {
        const csv = exportCsvText(repo, listId) // fails first if the list is gone
        const listName = repo.listLists().find((l) => l.id === listId)?.name ?? null
        return { saved: await files.saveText(exportFileName(listName), csv) }
      }),
    ploverLoad: () =>
      guard(async () => {
        const file = await files.openJson()
        return file === null ? null : dictionary.load(file.name, file.text)
      }),
    ploverBrowse: (query, offset, limit) => guard(() => dictionary.browse(query, offset, limit)),
    ploverAddMatching: (query, listId) => guard(() => dictionary.addMatching(query, listId)),
    ploverAddWords: (words, listId) => guard(() => dictionary.addWords(words, listId)),
    devicePorts: () => guard(() => device.ports()),
    deviceState: () => guard(() => device.state()),
    deviceSelect: (path) => guard(() => device.select(path))
  }
}

export function registerIpc(ipcMain: IpcMain, handlers: LexichordHandlers): void {
  for (const name of HANDLER_NAMES) {
    const handler = handlers[name] as (...args: unknown[]) => Promise<unknown>
    ipcMain.handle(ipcChannel(name), (_event, ...args) => handler(...args))
  }
}
