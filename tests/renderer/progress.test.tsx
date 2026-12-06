// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import type { QuizRunInput } from '../../src/core/quiz/stats'
import App from '../../src/renderer/src/App'
import { Progress } from '../../src/renderer/src/components/Progress'
import { installApi, type TestApi } from './helpers'

let t: TestApi
afterEach(() => {
  cleanup()
  t.close()
})

function setup(): ReturnType<typeof userEvent.setup> {
  t = installApi()
  return userEvent.setup()
}

const run = (over: Partial<QuizRunInput> = {}): QuizRunInput => ({
  startedAt: '2026-01-01T00:00:00.000Z',
  mode: 'timed',
  durationSec: 60,
  listId: null,
  kind: 'all',
  wordsShown: 4,
  correct: 3,
  missed: 1,
  elapsedMs: 60000,
  ...over
})

/** Records `right` correct and `wrong` missed attempts for a word. */
function test(entryId: number, right: number, wrong: number): void {
  const at = new Date('2026-01-05T00:00:00.000Z')
  for (let i = 0; i < right; i++)
    t.repo.recordAttempt({ entryId, correct: true, revealed: false, elapsedMs: 1 }, at)
  for (let i = 0; i < wrong; i++)
    t.repo.recordAttempt({ entryId, correct: false, revealed: false, elapsedMs: 1 }, at)
}

const wordsShown = (): (string | null)[] =>
  within(screen.getByRole('table', { name: 'Word accuracy' }))
    .getAllByRole('rowheader')
    .map((c) => c.textContent)

describe('Progress: scoreboard', () => {
  it('groups timed runs by duration and ranks the best score first', async () => {
    setup()
    t.repo.saveQuizRun(run({ correct: 2, missed: 0, wordsShown: 2 })) // score 2
    t.repo.saveQuizRun(run({ correct: 9, missed: 1, wordsShown: 10 })) // score 8.1
    t.repo.saveQuizRun(run({ durationSec: 300, correct: 20, missed: 0, wordsShown: 20 }))
    render(<Progress />)
    const one = await screen.findByRole('region', { name: '1 minute runs' })
    const scores = within(one)
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('cell')[0].textContent)
    expect(scores).toEqual(['8.1', '2'])
    expect(screen.getByRole('region', { name: '5 minute runs' })).toBeInTheDocument()
  })

  it('lists recent runs of any mode', async () => {
    setup()
    t.repo.saveQuizRun(run({ mode: 'smart', durationSec: null }))
    render(<Progress />)
    const recent = await screen.findByRole('table', { name: 'Recent runs' })
    expect(within(recent).getByText('Smart')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /minute runs/ })).not.toBeInTheDocument()
  })

  it('says so when there are no runs yet', async () => {
    setup()
    render(<Progress />)
    expect(await screen.findByText(/No quizzes yet/)).toBeInTheDocument()
  })

  it('still shows a run whose list was deleted', async () => {
    setup()
    const list = t.repo.createList('Common')
    t.repo.saveQuizRun(run({ listId: list.id }))
    t.repo.deleteList(list.id)
    render(<Progress />)
    expect(await screen.findByRole('region', { name: '1 minute runs' })).toBeInTheDocument()
  })
})

describe('Progress: words', () => {
  async function openWords(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    render(<Progress />)
    await user.click(await screen.findByRole('tab', { name: 'Words' }))
  }

  it('says so when no words have been tested', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KAT']])
    await openWords(user)
    expect(await screen.findByText('No words tested yet.')).toBeInTheDocument()
  })

  it('sorts weakest first by default and strongest first when switched', async () => {
    const user = setup()
    const strong = t.repo.addEntry('strong', [['STROPBG']])
    const weak = t.repo.addEntry('weak', [['WAOEBG']])
    test(strong.id, 3, 0)
    test(weak.id, 1, 2)
    await openWords(user)
    await screen.findByRole('table', { name: 'Word accuracy' })
    expect(wordsShown()).toEqual(['weak', 'strong'])
    await user.selectOptions(screen.getByLabelText('Sort'), 'strongest')
    expect(wordsShown()).toEqual(['strong', 'weak'])
  })

  it('"Only words I often miss" keeps 3+ attempts under 70% and hides the rest', async () => {
    const user = setup()
    const a = t.repo.addEntry('twice', [['TWAOEUS']])
    const b = t.repo.addEntry('seventy', [['SEFPB']])
    const c = t.repo.addEntry('third', [['THEURD']])
    test(a.id, 0, 2) // only 2 attempts
    test(b.id, 7, 3) // exactly 70%
    test(c.id, 1, 2) // 33%
    await openWords(user)
    await screen.findByRole('table', { name: 'Word accuracy' })
    expect(wordsShown()).toHaveLength(3)
    await user.click(screen.getByLabelText('Only words I often miss'))
    expect(wordsShown()).toEqual(['third'])
  })

  it('drops a deleted entry', async () => {
    const user = setup()
    const gone = t.repo.addEntry('gone', [['TKPWOPB']])
    const kept = t.repo.addEntry('kept', [['KEPT']])
    test(gone.id, 1, 0)
    test(kept.id, 1, 0)
    t.repo.deleteEntry(gone.id)
    await openWords(user)
    await screen.findByRole('table', { name: 'Word accuracy' })
    expect(wordsShown()).toEqual(['kept'])
  })

  it('paginates at 25 words', async () => {
    const user = setup()
    for (let i = 1; i <= 26; i++) {
      const e = t.repo.addEntry(`w${String(i).padStart(2, '0')}`, [['KAT']])
      test(e.id, 1, 0)
    }
    await openWords(user)
    await screen.findByRole('table', { name: 'Word accuracy' })
    expect(wordsShown()).toHaveLength(25)
    expect(wordsShown()).not.toContain('w26')
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(wordsShown()).toEqual(['w26'])
  })
})

describe('Progress: navigation', () => {
  it('is reachable from the main navigation', async () => {
    const user = setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Progress' }))
    expect(await screen.findByRole('tab', { name: 'Scoreboard' })).toBeInTheDocument()
  })
})
