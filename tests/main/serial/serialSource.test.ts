import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SerialStrokeSource,
  type PortFactory,
  type PortLike
} from '../../../src/main/serial/serialSource'

const KAT = Uint8Array.from([128, 8, 32, 0, 4, 0])
const STAR = Uint8Array.from([128, 0, 8, 0, 0, 0])
const RETRY_MS = 1000

class FakePort implements PortLike {
  closed = false
  private data: ((chunk: Uint8Array) => void)[] = []
  private close_: (() => void)[] = []
  private error: ((error: Error) => void)[] = []
  onData(cb: (chunk: Uint8Array) => void): void {
    this.data.push(cb)
  }
  onClose(cb: () => void): void {
    this.close_.push(cb)
  }
  onError(cb: (error: Error) => void): void {
    this.error.push(cb)
  }
  async close(): Promise<void> {
    this.closed = true
  }
  emitData(chunk: Uint8Array): void {
    this.data.forEach((cb) => cb(chunk))
  }
  emitClose(): void {
    this.close_.forEach((cb) => cb())
  }
  emitError(error: Error): void {
    this.error.forEach((cb) => cb(error))
  }
}

/** A port factory the test controls: each call either fails with the queued error or yields a new FakePort. */
function fakeFactory() {
  const ports: FakePort[] = []
  const failures: Error[] = []
  let calls = 0
  const open: PortFactory = async () => {
    calls++
    const failure = failures.shift()
    if (failure) throw failure
    const port = new FakePort()
    ports.push(port)
    return port
  }
  return { open, ports, failures, calls: () => calls }
}

function watch(source: SerialStrokeSource) {
  const strokes: string[] = []
  const statuses: { status: string; detail?: string }[] = []
  source.onStroke((s) => strokes.push(s))
  source.onStatus((status, detail) => statuses.push({ status, detail }))
  return { strokes, statuses, names: () => statuses.map((s) => s.status) }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('SerialStrokeSource', () => {
  it('turns port bytes into strokes and reports connecting then connected', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await source.start()
    factory.ports[0].emitData(KAT)
    factory.ports[0].emitData(STAR)
    expect(seen.strokes).toEqual(['KAT', '*'])
    expect(seen.names()).toEqual(['connecting', 'connected'])
  })

  it('reports busy with a Plover hint when the port is held, then connects once it is free', async () => {
    const factory = fakeFactory()
    factory.failures.push(new Error('Opening COM3: Access denied'))
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await expect(source.start()).resolves.toBeUndefined()
    expect(seen.statuses.at(-1)).toMatchObject({ status: 'busy' })
    expect(seen.statuses.at(-1)?.detail).toContain('Close Plover')
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(seen.names().at(-1)).toBe('connected')
    factory.ports[0].emitData(KAT)
    expect(seen.strokes).toEqual(['KAT'])
  })

  it('reports other open failures as error with the message and keeps retrying', async () => {
    const factory = fakeFactory()
    factory.failures.push(new Error('File not found'), new Error('File not found'))
    const source = new SerialStrokeSource({ path: 'COM9', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await source.start()
    expect(seen.statuses.at(-1)).toEqual({ status: 'error', detail: 'File not found' })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(factory.calls()).toBe(2)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(seen.names().at(-1)).toBe('connected')
  })

  it('recovers from an unplug: disconnected, then a fresh port, with one stroke per packet', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await source.start()
    factory.ports[0].emitClose()
    expect(seen.names().at(-1)).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(factory.ports).toHaveLength(2)
    factory.ports[0].emitData(STAR) // the dead port must stay silent
    factory.ports[1].emitData(KAT)
    expect(seen.strokes).toEqual(['KAT'])
    expect(seen.names().at(-1)).toBe('connected')
  })

  it('treats a port error after connecting like an unplug', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await source.start()
    factory.ports[0].emitError(new Error('device removed'))
    expect(seen.statuses.at(-1)).toEqual({ status: 'disconnected', detail: 'device removed' })
    expect(factory.ports[0].closed).toBe(true)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(seen.names().at(-1)).toBe('connected')
  })

  it('does not stitch a half packet from before an unplug onto bytes after the reconnect', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await source.start()
    factory.ports[0].emitData(KAT.slice(0, 3))
    factory.ports[0].emitClose()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    factory.ports[1].emitData(KAT.slice(3))
    expect(seen.strokes).toEqual([])
  })

  it('stop() closes the port, cancels retries, and reports disconnected', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const seen = watch(source)
    await source.start()
    await source.stop()
    expect(factory.ports[0].closed).toBe(true)
    expect(seen.names().at(-1)).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(RETRY_MS * 5)
    expect(factory.calls()).toBe(1)
  })

  it('stop() while retrying prevents any further attempts', async () => {
    const factory = fakeFactory()
    factory.failures.push(new Error('Access denied'))
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    await source.start()
    await source.stop()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 5)
    expect(factory.calls()).toBe(1)
  })

  it('closes a port that finishes opening after stop() instead of using it', async () => {
    let finish!: (port: PortLike) => void
    const late = new FakePort()
    const open: PortFactory = () => new Promise<PortLike>((resolve) => (finish = resolve))
    const source = new SerialStrokeSource({ path: 'COM3', open, retryMs: RETRY_MS })
    const seen = watch(source)
    const started = source.start()
    await source.stop()
    finish(late)
    await started
    expect(late.closed).toBe(true)
    expect(seen.names()).not.toContain('connected')
  })

  it('opens only one port when started twice', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    await Promise.all([source.start(), source.start()])
    expect(factory.calls()).toBe(1)
  })

  it('stops delivering to a listener once it unsubscribes', async () => {
    const factory = fakeFactory()
    const source = new SerialStrokeSource({ path: 'COM3', open: factory.open, retryMs: RETRY_MS })
    const strokes: string[] = []
    const off = source.onStroke((s) => strokes.push(s))
    await source.start()
    factory.ports[0].emitData(KAT)
    off()
    factory.ports[0].emitData(STAR)
    expect(strokes).toEqual(['KAT'])
  })
})
