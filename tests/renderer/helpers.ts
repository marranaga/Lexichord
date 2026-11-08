import { vi } from 'vitest'
import type { DeviceStatus } from '../../src/core/steno/source'
import type { Stroke } from '../../src/core/steno/keys'
import { LibraryRepo } from '../../src/main/db/repo'
import { openDatabase } from '../../src/main/db/schema'
import { createHandlers, type DeviceController, type FileDialogs } from '../../src/main/ipc'
import type { DeviceState, LexichordApi, PortInfo } from '../../src/shared/api'

export interface TestApi {
  api: LexichordApi
  repo: LibraryRepo
  device: DeviceController
  files: FileDialogs
  emitStatus(status: DeviceStatus, detail?: string): void
  emitStroke(stroke: Stroke): void
  close(): void
}

/**
 * Installs `window.lexichord` backed by the real repository and handlers on an in-memory
 * database, so renderer tests exercise real validation and real error messages.
 */
export function installApi(
  options: {
    state?: DeviceState
    ports?: PortInfo[]
    now?: Date
    /** Defaults: the open dialog is cancelled and the save dialog succeeds. */
    files?: Partial<FileDialogs>
  } = {}
): TestApi {
  const db = openDatabase()
  const repo = new LibraryRepo(db)
  const device: DeviceController = {
    ports: async () => options.ports ?? [],
    state: () => options.state ?? { path: null, status: 'disconnected' },
    select: async () => undefined
  }
  const files: FileDialogs = {
    openText: vi.fn(options.files?.openText ?? (async () => null)),
    openJson: vi.fn(options.files?.openJson ?? (async () => null)),
    saveText: vi.fn(options.files?.saveText ?? (async () => true))
  }
  const handlers = createHandlers({
    repo,
    device,
    files,
    now: () => options.now ?? new Date('2026-01-01T00:00:00.000Z')
  })
  const strokeListeners = new Set<(s: Stroke) => void>()
  const statusListeners = new Set<(s: DeviceStatus, d?: string) => void>()
  const api: LexichordApi = {
    ...handlers,
    onStroke: (cb) => {
      strokeListeners.add(cb)
      return () => strokeListeners.delete(cb)
    },
    onStatus: (cb) => {
      statusListeners.add(cb)
      return () => statusListeners.delete(cb)
    }
  }
  window.lexichord = api
  return {
    api,
    repo,
    device,
    files,
    emitStatus: (status, detail) => statusListeners.forEach((cb) => cb(status, detail)),
    emitStroke: (stroke) => strokeListeners.forEach((cb) => cb(stroke)),
    close: () => db.close()
  }
}
