import type { Stroke } from '../core/steno/keys'
import type { DeviceStatus, StrokeSource } from '../core/steno/source'
import type { DeviceState, PortInfo } from '../shared/api'
import type { LibraryRepo } from './db/repo'

const SERIAL_PATH_SETTING = 'serialPath'

export class DeviceError extends Error {
  constructor(
    readonly code: 'invalid_port',
    message: string
  ) {
    super(message)
    this.name = 'DeviceError'
  }
}

export interface DeviceManagerDeps {
  repo: Pick<LibraryRepo, 'getSetting' | 'setSetting'>
  createSource: (path: string) => StrokeSource
  listPorts: () => Promise<PortInfo[]>
}

/** Owns the current stroke source, remembers the chosen port, and re-broadcasts events across restarts. */
export class DeviceManager {
  private source: StrokeSource | null = null
  private unsubscribe: (() => void)[] = []
  private path: string | null = null
  private status: DeviceStatus = 'disconnected'
  private detail: string | undefined
  private readonly strokeListeners = new Set<(stroke: Stroke) => void>()
  private readonly statusListeners = new Set<(status: DeviceStatus, detail?: string) => void>()

  constructor(private readonly deps: DeviceManagerDeps) {}

  onStroke(cb: (stroke: Stroke) => void): () => void {
    this.strokeListeners.add(cb)
    return () => this.strokeListeners.delete(cb)
  }

  onStatus(cb: (status: DeviceStatus, detail?: string) => void): () => void {
    this.statusListeners.add(cb)
    return () => this.statusListeners.delete(cb)
  }

  /** Reopens the port chosen last time, if any. */
  async init(): Promise<void> {
    const saved = this.deps.repo.getSetting(SERIAL_PATH_SETTING)
    if (saved) await this.activate(saved)
  }

  async select(path: string): Promise<void> {
    const trimmed = path.trim()
    if (trimmed === '') throw new DeviceError('invalid_port', 'Choose a port')
    await this.activate(trimmed)
    this.deps.repo.setSetting(SERIAL_PATH_SETTING, trimmed)
  }

  state(): DeviceState {
    return this.detail === undefined
      ? { path: this.path, status: this.status }
      : { path: this.path, status: this.status, detail: this.detail }
  }

  ports(): Promise<PortInfo[]> {
    return this.deps.listPorts()
  }

  async dispose(): Promise<void> {
    await this.detach()
  }

  private async activate(path: string): Promise<void> {
    await this.detach()
    this.path = path
    this.status = 'disconnected'
    this.detail = undefined
    const source = this.deps.createSource(path)
    this.source = source
    this.unsubscribe = [
      source.onStroke((stroke) => {
        if (this.source === source) this.strokeListeners.forEach((cb) => cb(stroke))
      }),
      source.onStatus((status, detail) => {
        if (this.source !== source) return
        this.status = status
        this.detail = detail
        this.statusListeners.forEach((cb) => cb(status, detail))
      })
    ]
    await source.start()
  }

  private async detach(): Promise<void> {
    this.unsubscribe.forEach((off) => off())
    this.unsubscribe = []
    const old = this.source
    this.source = null
    if (old) await old.stop()
  }
}
