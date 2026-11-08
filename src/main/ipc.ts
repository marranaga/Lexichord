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

export interface DeviceController {
  ports(): Promise<PortInfo[]>
  state(): DeviceState
  select(path: string): Promise<void>
}

export interface IpcDeps {
  repo: LibraryRepo
  device: DeviceController
  now: () => Date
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

export function createHandlers({ repo, device, now }: IpcDeps): LexichordHandlers {
  return {
    addEntry: (word, outlines, listIds) => guard(() => repo.addEntry(word, outlines, listIds)),
    updateEntry: (id, patch) => guard(() => repo.updateEntry(id, patch)),
    deleteEntry: (id) => guard(() => repo.deleteEntry(id)),
    listEntries: (listId) => guard(() => repo.listEntries(listId)),
    listLists: () => guard(() => repo.listLists()),
    createList: (name) => guard(() => repo.createList(name)),
    renameList: (id, name) => guard(() => repo.renameList(id, name)),
    deleteList: (id) => guard(() => repo.deleteList(id)),
    setMembership: (entryId, listIds) => guard(() => repo.setMembership(entryId, listIds)),
    cardsForQuiz: (listId, onlyDue, limit) =>
      guard(() => repo.cardsForQuiz(listId, now(), onlyDue, limit)),
    recordAttempt: (attempt) => guard(() => repo.recordAttempt(attempt, now())),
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
