import { afterEach, describe, expect, it } from 'vitest'
import type { Stroke } from '../../src/core/steno/keys'
import type { DeviceStatus, StrokeSource } from '../../src/core/steno/source'
import { DeviceManager } from '../../src/main/device'
import { LibraryRepo } from '../../src/main/db/repo'
import { openDatabase } from '../../src/main/db/schema'

class FakeSource implements StrokeSource {
  started = 0
  stopped = 0
  private strokes = new Set<(s: Stroke) => void>()
  private statuses = new Set<(s: DeviceStatus, detail?: string) => void>()
  constructor(readonly path: string) {}
  onStroke(cb: (s: Stroke) => void): () => void {
    this.strokes.add(cb)
    return () => this.strokes.delete(cb)
  }
  onStatus(cb: (s: DeviceStatus, detail?: string) => void): () => void {
    this.statuses.add(cb)
    return () => this.statuses.delete(cb)
  }
  async start(): Promise<void> {
    this.started++
  }
  async stop(): Promise<void> {
    this.stopped++
  }
  emitStroke(s: Stroke): void {
    this.strokes.forEach((cb) => cb(s))
  }
  emitStatus(s: DeviceStatus, detail?: string): void {
    this.statuses.forEach((cb) => cb(s, detail))
  }
}

const dbs: ReturnType<typeof openDatabase>[] = []
afterEach(() => dbs.splice(0).forEach((db) => db.close()))

function setup(savedPath?: string) {
  const db = openDatabase()
  dbs.push(db)
  const repo = new LibraryRepo(db)
  if (savedPath) repo.setSetting('serialPath', savedPath)
  const sources: FakeSource[] = []
  const manager = new DeviceManager({
    repo,
    createSource: (path) => {
      const source = new FakeSource(path)
      sources.push(source)
      return source
    },
    listPorts: async () => [{ path: 'COM3', label: 'COM3 — Test' }]
  })
  return { repo, manager, sources }
}

describe('DeviceManager', () => {
  it('starts nothing when no port has been chosen', async () => {
    const { manager, sources } = setup()
    await manager.init()
    expect(sources).toHaveLength(0)
    expect(manager.state()).toEqual({ path: null, status: 'disconnected' })
  })

  it('reopens the saved port at launch', async () => {
    const { manager, sources } = setup('COM3')
    await manager.init()
    expect(sources.map((s) => s.path)).toEqual(['COM3'])
    expect(sources[0].started).toBe(1)
    expect(manager.state().path).toBe('COM3')
  })

  it('select() saves the port, stops the old source, and starts a new one', async () => {
    const { repo, manager, sources } = setup('COM3')
    await manager.init()
    await manager.select('COM4')
    expect(repo.getSetting('serialPath')).toBe('COM4')
    expect(sources[0].stopped).toBe(1)
    expect(sources[1]).toMatchObject({ path: 'COM4', started: 1 })
    expect(manager.state().path).toBe('COM4')
  })

  it('rejects an empty port without touching the running source', async () => {
    const { repo, manager, sources } = setup('COM3')
    await manager.init()
    await expect(manager.select('  ')).rejects.toMatchObject({ code: 'invalid_port' })
    expect(sources[0].stopped).toBe(0)
    expect(repo.getSetting('serialPath')).toBe('COM3')
  })

  it('forwards strokes from the active source only', async () => {
    const { manager, sources } = setup('COM3')
    const strokes: string[] = []
    manager.onStroke((s) => strokes.push(s))
    await manager.init()
    await manager.select('COM4')
    sources[0].emitStroke('OLD')
    sources[1].emitStroke('KAT')
    expect(strokes).toEqual(['KAT'])
  })

  it('forwards status changes and keeps the latest in state()', async () => {
    const { manager, sources } = setup('COM3')
    const seen: { status: DeviceStatus; detail?: string }[] = []
    manager.onStatus((status, detail) => seen.push({ status, detail }))
    await manager.init()
    sources[0].emitStatus('busy', 'Close Plover')
    expect(seen).toEqual([{ status: 'busy', detail: 'Close Plover' }])
    expect(manager.state()).toEqual({ path: 'COM3', status: 'busy', detail: 'Close Plover' })
  })

  it('resets the status when the port is switched', async () => {
    const { manager, sources } = setup('COM3')
    await manager.init()
    sources[0].emitStatus('connected')
    await manager.select('COM4')
    expect(manager.state()).toEqual({ path: 'COM4', status: 'disconnected' })
  })

  it('lists ports and stops the source on dispose', async () => {
    const { manager, sources } = setup('COM3')
    await manager.init()
    expect(await manager.ports()).toEqual([{ path: 'COM3', label: 'COM3 — Test' }])
    await manager.dispose()
    expect(sources[0].stopped).toBe(1)
  })
})
