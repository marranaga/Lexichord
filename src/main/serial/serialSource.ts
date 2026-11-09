import { GeminiPrParser } from '../../core/steno/gemini'
import type { Stroke } from '../../core/steno/keys'
import type { DeviceStatus, StrokeSource } from '../../core/steno/source'

/** The few things we need from a serial port, so tests can supply a fake. */
export interface PortLike {
  onData(cb: (chunk: Uint8Array) => void): void
  onClose(cb: () => void): void
  onError(cb: (error: Error) => void): void
  close(): Promise<void>
}

/** Resolves with an open port, or rejects with the reason it could not be opened. */
export type PortFactory = (path: string) => Promise<PortLike>

export interface SerialSourceOptions {
  path: string
  open: PortFactory
  retryMs?: number
}

const DEFAULT_RETRY_MS = 2000
const PORT_HELD_PATTERN = /access denied|eacces|ebusy|busy|in use|cannot lock|temporarily unavailable/i
export const PORT_HELD_HINT = 'Close Plover or any program using this port, then try again.'

export function describeOpenError(error: unknown): { status: DeviceStatus; detail: string } {
  const message = error instanceof Error ? error.message : String(error)
  return PORT_HELD_PATTERN.test(message)
    ? { status: 'busy', detail: PORT_HELD_HINT }
    : { status: 'error', detail: message }
}

/** Reads Gemini PR strokes from a serial port and keeps trying to reconnect. */
export class SerialStrokeSource implements StrokeSource {
  private readonly strokeListeners = new Set<(stroke: Stroke) => void>()
  private readonly statusListeners = new Set<(status: DeviceStatus, detail?: string) => void>()
  private readonly parser = new GeminiPrParser()
  private readonly retryMs: number
  private port: PortLike | null = null
  private running = false
  private opening = false
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  /** Bumped by every connect attempt and by stop(), so a late open result can tell it is stale. */
  private generation = 0
  private current: { status: DeviceStatus; detail?: string } = { status: 'disconnected' }

  constructor(private readonly options: SerialSourceOptions) {
    this.retryMs = options.retryMs ?? DEFAULT_RETRY_MS
  }

  get status(): { status: DeviceStatus; detail?: string } {
    return this.current
  }

  onStroke(cb: (stroke: Stroke) => void): () => void {
    this.strokeListeners.add(cb)
    return () => this.strokeListeners.delete(cb)
  }

  onStatus(cb: (status: DeviceStatus, detail?: string) => void): () => void {
    this.statusListeners.add(cb)
    return () => this.statusListeners.delete(cb)
  }

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    await this.connect()
  }

  async stop(): Promise<void> {
    this.running = false
    this.generation++
    this.clearRetry()
    const port = this.port
    this.port = null
    this.parser.reset()
    if (port) await port.close().catch(() => undefined)
    this.setStatus('disconnected')
  }

  private async connect(): Promise<void> {
    if (!this.running || this.opening || this.port) return
    this.opening = true
    const generation = ++this.generation
    this.setStatus('connecting')

    let port: PortLike
    try {
      port = await this.options.open(this.options.path)
    } catch (error) {
      this.opening = false
      if (generation !== this.generation) return
      const { status, detail } = describeOpenError(error)
      this.setStatus(status, detail)
      this.scheduleRetry()
      return
    }
    this.opening = false

    if (generation !== this.generation || !this.running) {
      await port.close().catch(() => undefined)
      // start() may have been called again while this attempt was in flight and skipped.
      if (this.running) void this.connect()
      return
    }

    this.parser.reset()
    this.port = port
    port.onData((chunk) => {
      if (this.port !== port) return
      for (const stroke of this.parser.push(chunk)) this.strokeListeners.forEach((cb) => cb(stroke))
    })
    const lost = (detail?: string): void => {
      if (this.port !== port) return
      this.port = null
      this.parser.reset()
      this.setStatus('disconnected', detail)
      this.scheduleRetry()
    }
    port.onClose(() => lost())
    port.onError((error) => {
      lost(error.message)
      void port.close().catch(() => undefined)
    })
    this.setStatus('connected')
  }

  private scheduleRetry(): void {
    if (!this.running) return
    this.clearRetry()
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.connect()
    }, this.retryMs)
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  private setStatus(status: DeviceStatus, detail?: string): void {
    if (this.current.status === status && this.current.detail === detail) return
    this.current = { status, detail }
    this.statusListeners.forEach((cb) => cb(status, detail))
  }
}

/** Opens a real serial port at the Gemini PR settings (9600 8N1). */
export const openSerialPort: PortFactory = async (path) => {
  const { SerialPort } = await import('serialport')
  return new Promise<PortLike>((resolve, reject) => {
    const serial = new SerialPort({
      path,
      baudRate: 9600,
      dataBits: 8,
      stopBits: 1,
      parity: 'none',
      autoOpen: false
    })
    serial.open((error) => {
      if (error) return reject(error)
      resolve({
        onData: (cb) => serial.on('data', cb),
        onClose: (cb) => serial.on('close', cb),
        onError: (cb) => serial.on('error', cb),
        close: () =>
          new Promise<void>((done) => (serial.isOpen ? serial.close(() => done()) : done()))
      })
    })
  })
}

export async function listPorts(): Promise<{ path: string; label: string }[]> {
  const { SerialPort } = await import('serialport')
  const ports = await SerialPort.list()
  return ports.map((p) => ({
    path: p.path,
    label: [p.path, p.manufacturer].filter(Boolean).join(' — ')
  }))
}
