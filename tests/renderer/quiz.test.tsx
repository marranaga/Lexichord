// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Quiz } from '../../src/renderer/src/components/Quiz'
import { installApi, type TestApi } from './helpers'

const CONNECTED = { path: 'COM3', status: 'connected' as const }
type User = ReturnType<typeof userEvent.setup>

let t: TestApi
function setup(state: Parameters<typeof installApi>[0] = { state: CONNECTED }) {
  t = installApi(state)
  t.repo.addEntry('cat', [['KAT'], ['KA', 'T']])
  t.repo.addEntry('dog', [['TKOG']])
  t.repo.addEntry('sun', [['SUPB']])
}

beforeEach(() => setup())
afterEach(() => {
  cleanup()
  t.close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Starts a deterministic (unshuffled) quiz. */
async function start(user: User, options: { mode?: string } = {}) {
  await screen.findByRole('button', { name: 'Start quiz' })
  await user.selectOptions(screen.getByLabelText('Mode'), options.mode ?? 'smart')
  await user.click(screen.getByLabelText('Shuffle'))
  await user.click(screen.getByRole('button', { name: 'Start quiz' }))
}

const stroke = (s: string) => act(async () => t.emitStroke(s))
const word = (name: string) => screen.getByRole('heading', { name })

describe('Quiz: answering', () => {
  it('shows success for a correct stroke and moves to the next word', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    expect(await screen.findByRole('heading', { name: 'cat' })).toBeInTheDocument()
    await stroke('KAT')
    expect(screen.getByRole('status')).toHaveTextContent('Correct')
    expect(word('dog')).toBeInTheDocument()
  })

  it('accepts a multi-stroke alternative and says to keep going after the first stroke', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KA')
    expect(screen.getByRole('status')).toHaveTextContent('keep going')
    expect(word('cat')).toBeInTheDocument()
    await stroke('T')
    expect(word('dog')).toBeInTheDocument()
  })

  it('shows incorrect for a wrong stroke and keeps the card', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('TKOG')
    expect(screen.getByRole('status')).toHaveTextContent('Not quite')
    expect(word('cat')).toBeInTheDocument()
  })

  it('shows what was stroked when it was wrong, so a mis-stroke can be told from a bad connection', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('TKOG')
    expect(screen.getByRole('status')).toHaveTextContent('You stroked TKOG')
  })

  it('reveals the preferred outline, counts it as a miss, and moves on', async () => {
    const user = userEvent.setup()
    const record = vi.spyOn(t.api, 'recordAttempt')
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await user.click(screen.getByRole('button', { name: 'Reveal answer' }))
    expect(screen.getByRole('status')).toHaveTextContent('The answer is KAT')
    expect(word('dog')).toBeInTheDocument()
    expect(record).toHaveBeenCalledWith({
      entryId: 1,
      correct: false,
      revealed: true,
      elapsedMs: expect.any(Number)
    })
  })

  it('records each attempt exactly once', async () => {
    const user = userEvent.setup()
    const record = vi.spyOn(t.api, 'recordAttempt')
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('TKOG')
    await stroke('TKOG')
    expect(record).toHaveBeenCalledTimes(1)
    await stroke('KAT')
    expect(record).toHaveBeenCalledTimes(1)
    await stroke('TKOG')
    expect(record).toHaveBeenCalledTimes(2)
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ entryId: 2, correct: true }))
  })

  it('persists the schedule so a correct word is no longer due', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KAT')
    await vi.waitFor(() => expect(t.repo.listEntries()[0].srs).toMatchObject({ reps: 1 }))
  })
})

describe('Quiz: machine connection', () => {
  it('pauses on disconnect, ignores strokes, and resumes on the same card without losing or doubling an attempt', async () => {
    const user = userEvent.setup()
    const record = vi.spyOn(t.api, 'recordAttempt')
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })

    await act(async () => t.emitStatus('disconnected'))
    expect(screen.getByRole('alert')).toHaveTextContent('Reconnect your machine to continue')
    await stroke('KAT')
    expect(word('cat')).toBeInTheDocument()
    expect(record).not.toHaveBeenCalled()

    await act(async () => t.emitStatus('connected'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(word('cat')).toBeInTheDocument()
    await stroke('KAT')
    expect(word('dog')).toBeInTheDocument()
    expect(record).toHaveBeenCalledTimes(1)
  })

  it('starts paused when the machine is not connected', async () => {
    t.close()
    setup({ state: { path: null, status: 'disconnected' } })
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Reconnect your machine to continue')
    await stroke('KAT')
    expect(word('cat')).toBeInTheDocument()
  })
})

describe('Quiz: setup', () => {
  it('says so instead of starting when there is nothing to quiz', async () => {
    t.close()
    t = installApi({ state: CONNECTED })
    const user = userEvent.setup()
    render(<Quiz />)
    await user.click(await screen.findByRole('button', { name: 'Start quiz' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing to quiz')
    expect(screen.getByRole('button', { name: 'Start quiz' })).toBeInTheDocument()
  })

  it('leaves out words that are not due yet, unless asked to include them', async () => {
    t.repo.recordAttempt(
      { entryId: 1, correct: true, revealed: false, elapsedMs: 1 },
      new Date('2026-01-01T00:00:00.000Z')
    )
    const user = userEvent.setup()
    render(<Quiz />)
    await user.selectOptions(await screen.findByLabelText('Mode'), 'sequential')
    expect(screen.getByLabelText('Only entries that are due')).toBeChecked()
    await start(user, { mode: 'sequential' })
    expect(await screen.findByRole('heading', { name: 'dog' })).toBeInTheDocument()
    await stroke('TKOG')
    await stroke('SUPB')
    expect(screen.getByRole('heading', { name: 'Session complete' })).toBeInTheDocument()
    expect(screen.getByText('Correct: 2')).toBeInTheDocument()
  })

  it('quizzes only the chosen list', async () => {
    const list = t.repo.createList('Small')
    t.repo.setMembership(3, [list.id]) // only "sun" is in the list
    const user = userEvent.setup()
    render(<Quiz />)
    await screen.findByRole('option', { name: 'Small' }) // options load asynchronously
    await user.selectOptions(screen.getByLabelText('List'), String(list.id))
    await start(user, { mode: 'sequential' })
    expect(await screen.findByRole('heading', { name: 'sun' })).toBeInTheDocument()
  })

  it('caps the session at the chosen length', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await user.selectOptions(await screen.findByLabelText('Mode'), 'sequential')
    await user.clear(screen.getByLabelText('Session length'))
    await user.type(screen.getByLabelText('Session length'), '1')
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KAT')
    expect(screen.getByRole('heading', { name: 'Session complete' })).toBeInTheDocument()
  })

  it('defaults to a one-minute timed quiz that includes words that are not due', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await screen.findByRole('button', { name: 'Start quiz' })
    expect(screen.getByLabelText('Mode')).toHaveValue('timed')
    expect(screen.getByLabelText('Duration (minutes)')).toHaveValue(1)
    expect(screen.getByLabelText('Only entries that are due')).not.toBeChecked()
    expect(screen.queryByLabelText('Session length')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Mode'), 'sequential')
    expect(screen.getByLabelText('Session length')).toBeInTheDocument()
    expect(screen.queryByLabelText('Duration (minutes)')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Only entries that are due')).toBeChecked()
  })
})

describe('Quiz: timed runs', () => {
  it('saves a finished run and shows its score and rate', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'timed' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KAT')
    await stroke('TKOG')
    await stroke('SUPB')
    await user.click(screen.getByRole('button', { name: 'Reveal answer' })) // cat again: a miss
    await user.click(screen.getByRole('button', { name: 'End session' }))
    expect(await screen.findByText('Score: 2.25')).toBeInTheDocument()
    expect(screen.getByText('Words shown: 4')).toBeInTheDocument()
    expect(screen.getByText(/^Correct per minute: /)).toBeInTheDocument()
    await vi.waitFor(() =>
      expect(t.repo.listQuizRuns()[0]).toMatchObject({
        mode: 'timed',
        durationSec: 60,
        correct: 3,
        missed: 1,
        score: 2.25
      })
    )
  })

  it('keeps cycling a three-word list past three words', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'timed' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KAT')
    await stroke('TKOG')
    await stroke('SUPB')
    expect(word('cat')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Session complete' })).not.toBeInTheDocument()
  })

  it('clamps a duration over an hour to 60 minutes', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await screen.findByRole('button', { name: 'Start quiz' })
    await user.clear(screen.getByLabelText('Duration (minutes)'))
    await user.type(screen.getByLabelText('Duration (minutes)'), '90')
    await user.click(screen.getByLabelText('Shuffle'))
    await user.click(screen.getByRole('button', { name: 'Start quiz' }))
    await screen.findByRole('heading', { name: 'cat' })
    expect(screen.getByText(/Time left: 60:00/)).toBeInTheDocument()
    await stroke('KAT')
    await user.click(screen.getByRole('button', { name: 'End session' }))
    await vi.waitFor(() => expect(t.repo.listQuizRuns()[0]?.durationSec).toBe(3600))
  })

  it('saves nothing when the run ends with no attempts', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'timed' })
    await screen.findByRole('heading', { name: 'cat' })
    await user.click(screen.getByRole('button', { name: 'End session' }))
    expect(await screen.findByRole('heading', { name: 'Session complete' })).toBeInTheDocument()
    expect(screen.getByText('Score: 0')).toBeInTheDocument()
    expect(t.repo.listQuizRuns()).toEqual([])
  })

  it('announces a new best only when a later run beats the earlier one', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'timed' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KAT')
    await user.click(screen.getByRole('button', { name: 'End session' }))
    await vi.waitFor(() => expect(t.repo.listQuizRuns()).toHaveLength(1))
    expect(screen.queryByText(/New best/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New session' }))
    await start(user, { mode: 'timed' })
    await screen.findByRole('heading', { name: 'dog' }) // cat was just answered, so it is last
    await stroke('TKOG')
    await stroke('SUPB')
    await user.click(screen.getByRole('button', { name: 'End session' }))
    expect(await screen.findByText('New best for 1 minute runs!')).toBeInTheDocument()
  })
})

describe('Quiz: summary and timing', () => {
  it('summarizes the session and offers a new one', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await user.click(screen.getByRole('button', { name: 'Reveal answer' }))
    await stroke('TKOG')
    await stroke('SUPB')

    expect(screen.getByRole('heading', { name: 'Session complete' })).toBeInTheDocument()
    expect(screen.getByText('Correct: 2')).toBeInTheDocument()
    expect(screen.getByText('Missed: 1')).toBeInTheDocument()
    expect(screen.getByText('Revealed: 1')).toBeInTheDocument()
    expect(screen.getByText('Accuracy: 67%')).toBeInTheDocument()
    expect(screen.getByText(/^Average time per correct word: \d+\.\d s$/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New session' }))
    expect(screen.getByRole('button', { name: 'Start quiz' })).toBeInTheDocument()
  })

  it('lets the user end a session early', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    await stroke('KAT')
    await user.click(screen.getByRole('button', { name: 'End session' }))
    expect(screen.getByRole('heading', { name: 'Session complete' })).toBeInTheDocument()
    expect(screen.getByText('Correct: 1')).toBeInTheDocument()
  })

  it('ends a timed drill when the time runs out, even with no strokes', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'timed' })
    await screen.findByRole('heading', { name: 'cat' })
    expect(screen.getByText(/Time left: (1:00|0:59)/)).toBeInTheDocument()

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.now() + 61000))
    expect(await screen.findByRole('heading', { name: 'Session complete' })).toBeInTheDocument()
  })
})

describe('Quiz: accessibility', () => {
  it('announces feedback politely and lets the keyboard reach and use Reveal', async () => {
    const user = userEvent.setup()
    render(<Quiz />)
    await start(user, { mode: 'sequential' })
    await screen.findByRole('heading', { name: 'cat' })
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')

    const reveal = screen.getByRole('button', { name: 'Reveal answer' })
    for (let i = 0; i < 4 && document.activeElement !== reveal; i++) await user.tab()
    expect(reveal).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('The answer is KAT')
  })
})
