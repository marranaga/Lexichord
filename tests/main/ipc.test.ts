import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceController } from '../../src/main/ipc'
import { createHandlers } from '../../src/main/ipc'
import { LibraryRepo } from '../../src/main/db/repo'
import { openDatabase } from '../../src/main/db/schema'
import { HANDLER_NAMES } from '../../src/shared/api'

const dbs: ReturnType<typeof openDatabase>[] = []
afterEach(() => dbs.splice(0).forEach((db) => db.close()))

function setup(now = new Date('2026-01-01T00:00:00.000Z')) {
  const db = openDatabase()
  dbs.push(db)
  const repo = new LibraryRepo(db)
  const device: DeviceController = {
    ports: vi.fn(async () => [{ path: 'COM3', label: 'COM3' }]),
    state: vi.fn(() => ({ path: 'COM3', status: 'connected' as const })),
    select: vi.fn(async () => undefined)
  }
  return { repo, device, handlers: createHandlers({ repo, device, now: () => now }) }
}

/** What the renderer actually receives: structured-clone-safe plain data. */
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value))

describe('createHandlers', () => {
  it('has a handler for every name the preload exposes', () => {
    const { handlers } = setup()
    expect(Object.keys(handlers).sort()).toEqual([...HANDLER_NAMES].sort())
  })

  it('delegates library calls to the repo and returns plain data', async () => {
    const { handlers } = setup()
    const added = await handlers.addEntry('cat', [['KAT']])
    expect(added).toMatchObject({ ok: true, value: { word: 'cat', outlines: [['KAT']] } })
    expect(wire(added)).toEqual(added)
    const list = await handlers.createList('Briefs')
    if (!added.ok || !list.ok) throw new Error('setup failed')
    await handlers.setMembership(added.value.id, [list.value.id])
    const entries = await handlers.listEntries(list.value.id)
    expect(entries).toMatchObject({ ok: true, value: [{ word: 'cat', listIds: [list.value.id] }] })
    expect(await handlers.listLists()).toEqual({ ok: true, value: [list.value] })
  })

  it('turns a repo error into a failed result instead of rejecting', async () => {
    const { handlers } = setup()
    await handlers.addEntry('cat', [['KAT']])
    const again = await handlers.addEntry('cat', [['KAT']])
    expect(again).toEqual({
      ok: false,
      code: 'duplicate_word',
      message: expect.stringContaining('cat')
    })
  })

  it('turns an unexpected error into an internal failed result', async () => {
    const { repo, handlers } = setup()
    vi.spyOn(repo, 'listLists').mockImplementation(() => {
      throw new TypeError('boom')
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await handlers.listLists()).toEqual({ ok: false, code: 'internal', message: 'boom' })
  })

  it('stamps quiz queries and attempts with the main-process clock', async () => {
    const { repo, handlers } = setup(new Date('2026-03-01T00:00:00.000Z'))
    const added = await handlers.addEntry('cat', [['KAT']])
    if (!added.ok) throw new Error('setup failed')
    await handlers.recordAttempt({
      entryId: added.value.id,
      correct: true,
      revealed: false,
      elapsedMs: 10
    })
    expect(repo.listEntries()[0].srs?.dueAt).toBe('2026-03-02T00:00:00.000Z')
    const due = await handlers.cardsForQuiz(null, true, 10)
    expect(due).toEqual({ ok: true, value: [] })
    const all = await handlers.cardsForQuiz(null, false, 10)
    expect(all).toMatchObject({ ok: true, value: [{ word: 'cat' }] })
  })

  it('delegates device calls to the device controller', async () => {
    const { device, handlers } = setup()
    expect(await handlers.devicePorts()).toEqual({
      ok: true,
      value: [{ path: 'COM3', label: 'COM3' }]
    })
    expect(await handlers.deviceState()).toEqual({
      ok: true,
      value: { path: 'COM3', status: 'connected' }
    })
    expect(await handlers.deviceSelect('COM4')).toEqual({ ok: true, value: undefined })
    expect(device.select).toHaveBeenCalledWith('COM4')
  })

  it('reports a device failure as a failed result carrying its code', async () => {
    const { device, handlers } = setup()
    vi.mocked(device.select).mockRejectedValueOnce(
      Object.assign(new Error('A port is required'), { code: 'invalid_port' })
    )
    expect(await handlers.deviceSelect('')).toEqual({
      ok: false,
      code: 'invalid_port',
      message: 'A port is required'
    })
  })
})
