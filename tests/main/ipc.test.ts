import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceController, FileDialogs } from '../../src/main/ipc'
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
  const files: FileDialogs = {
    openText: vi.fn(async () => null),
    openJson: vi.fn(async () => null),
    saveText: vi.fn(async () => true)
  }
  return { repo, device, files, handlers: createHandlers({ repo, device, files, now: () => now }) }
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

  it('saves quiz runs and returns runs and word stats as plain data', async () => {
    const { handlers } = setup()
    const added = await handlers.addEntry('cat', [['KAT']])
    if (!added.ok) throw new Error('setup failed')
    await handlers.recordAttempt({
      entryId: added.value.id,
      correct: true,
      revealed: false,
      elapsedMs: 10
    })
    const saved = await handlers.saveQuizRun({
      startedAt: '2026-01-01T00:00:00.000Z',
      mode: 'timed',
      durationSec: 60,
      listId: null,
      kind: 'all',
      wordsShown: 1,
      correct: 1,
      missed: 0,
      elapsedMs: 60000
    })
    expect(saved).toMatchObject({ ok: true, value: { isBest: false, run: { score: 1 } } })
    expect(wire(saved)).toEqual(saved)
    const runs = await handlers.listQuizRuns()
    expect(runs).toMatchObject({ ok: true, value: [{ correct: 1, durationSec: 60 }] })
    expect(await handlers.wordStats()).toMatchObject({
      ok: true,
      value: [{ word: 'cat', attempts: 1, accuracy: 1 }]
    })
  })

  it('refuses to save a quiz run with no words', async () => {
    const { handlers } = setup()
    const result = await handlers.saveQuizRun({
      startedAt: '2026-01-01T00:00:00.000Z',
      mode: 'timed',
      durationSec: 60,
      listId: null,
      kind: 'all',
      wordsShown: 0,
      correct: 0,
      missed: 0,
      elapsedMs: 1000
    })
    expect(result).toMatchObject({ ok: false, code: 'invalid_run' })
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

  it('imports the CSV file chosen in the dialog and reports what happened', async () => {
    const { files, handlers, repo } = setup()
    vi.mocked(files.openText).mockResolvedValueOnce('word,outlines,list\ncat,KAT,A\ndog,kat,\n')
    const result = await handlers.importCsvFile()
    expect(result).toEqual({
      ok: true,
      value: {
        added: 1,
        skipped: 0,
        addedToLists: 0,
        listsCreated: 1,
        errors: [{ line: 3, message: expect.stringContaining('"kat"') }]
      }
    })
    expect(repo.listEntries().map((e) => e.word)).toEqual(['cat'])
  })

  it('returns null from an import the user cancelled, changing nothing', async () => {
    const { handlers, repo } = setup()
    expect(await handlers.importCsvFile()).toEqual({ ok: true, value: null })
    expect(repo.listEntries()).toEqual([])
  })

  it('exports the whole library under a default name and reports it was saved', async () => {
    const { files, handlers, repo } = setup()
    repo.addEntry('cat', [['KAT']])
    expect(await handlers.exportCsvFile(null)).toEqual({ ok: true, value: { saved: true } })
    expect(files.saveText).toHaveBeenCalledWith(
      'lexichord-library.csv',
      expect.stringContaining('cat,KAT,')
    )
  })

  it('names a list export after the list, with filename-safe characters', async () => {
    const { files, handlers, repo } = setup()
    const list = repo.createList('Theory ch. 3 / drills')
    repo.addEntry('cat', [['KAT']], [list.id])
    await handlers.exportCsvFile(list.id)
    expect(files.saveText).toHaveBeenCalledWith(
      'lexichord-Theory-ch.-3-drills.csv',
      expect.stringContaining('cat,KAT,Theory ch. 3 / drills')
    )
  })

  it('reports saved: false when the save dialog is cancelled', async () => {
    const { files, handlers } = setup()
    vi.mocked(files.saveText).mockResolvedValueOnce(false)
    expect(await handlers.exportCsvFile(null)).toEqual({ ok: true, value: { saved: false } })
  })

  it('fails an export of a list that no longer exists without opening a dialog', async () => {
    const { files, handlers } = setup()
    expect(await handlers.exportCsvFile(42)).toMatchObject({ ok: false, code: 'not_found' })
    expect(files.saveText).not.toHaveBeenCalled()
  })

  it('loads a Plover dictionary chosen in the dialog, then browses it and adds words', async () => {
    const { files, handlers, repo } = setup()
    vi.mocked(files.openJson).mockResolvedValueOnce({
      name: 'main.json',
      text: '{"KAT":"cat","KA/T":"cat","TKOG":"dog","S-P":"{^ ^}"}'
    })
    expect(await handlers.ploverLoad()).toEqual({
      ok: true,
      value: { name: 'main.json', words: 2, skipped: 1 }
    })
    expect(await handlers.ploverBrowse('cat', 0, 10)).toEqual({
      ok: true,
      value: { total: 1, words: [{ word: 'cat', outlines: [['KAT'], ['KA', 'T']] }] }
    })
    expect(await handlers.ploverAddWords(['cat', 'unicorn'], null)).toEqual({
      ok: true,
      value: { added: 1, existing: 0, missing: ['unicorn'] }
    })
    expect(repo.listEntries().map((e) => e.word)).toEqual(['cat'])
  })

  it('returns null when the dictionary dialog is cancelled and keeps what was loaded', async () => {
    const { files, handlers } = setup()
    vi.mocked(files.openJson).mockResolvedValueOnce({ name: 'a.json', text: '{"KAT":"cat"}' })
    await handlers.ploverLoad()
    expect(await handlers.ploverLoad()).toEqual({ ok: true, value: null })
    expect(await handlers.ploverBrowse('cat', 0, 5)).toMatchObject({ ok: true })
  })

  it('tells the user to load a dictionary first, and when a file is not one', async () => {
    const { files, handlers } = setup()
    expect(await handlers.ploverBrowse('', 0, 5)).toMatchObject({ ok: false, code: 'no_dictionary' })
    expect(await handlers.ploverAddMatching('', null)).toMatchObject({ ok: false, code: 'no_dictionary' })
    expect(await handlers.ploverAddWords(['cat'], null)).toMatchObject({
      ok: false,
      code: 'no_dictionary'
    })
    vi.mocked(files.openJson).mockResolvedValueOnce({ name: 'x.json', text: '[1, 2]' })
    expect(await handlers.ploverLoad()).toMatchObject({ ok: false, code: 'invalid_dictionary' })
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
