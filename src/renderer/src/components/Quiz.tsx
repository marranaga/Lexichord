import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { QuizSession } from '@core/quiz/session'
import { formatOutline } from '@core/steno/keys'
import { QuizSetup, type QuizChoice } from './QuizSetup'
import { QuizSummary } from './QuizSummary'

type Summary = ReturnType<QuizSession['summary']>
type Phase =
  | { kind: 'setup'; message?: string }
  | { kind: 'running'; session: QuizSession; choice: QuizChoice; startedAt: string }
  | {
      kind: 'summary'
      summary: Summary
      /** Which run this summary is for, so a late save result lands on the right screen. */
      runId: number
      minutes: number | null
      isBest: boolean | null
      saveError: string | null
    }

/** A timed quiz draws from the whole pool, so it asks for more words than any library holds. */
const WHOLE_POOL = 1_000_000

const FEEDBACK = {
  correct: 'Correct!',
  partial: 'Good, keep going.'
} as const

/** Echoing the wrong stroke lets a student tell a mis-stroke from a machine that sends the wrong thing. */
const wrongFeedback = (stroke: string): string =>
  `Not quite. You stroked ${stroke}. Try again, or reveal the answer.`

function formatTime(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

interface RunnerProps {
  session: QuizSession
  onDone: (summary: Summary) => void
}

function QuizRunner({ session, onDone }: RunnerProps): React.JSX.Element {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [feedback, setFeedback] = useState('')
  const [disconnected, setDisconnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const persisted = useRef(0)
  const finished = useRef(false)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  /** Saves attempts the session has recorded since the last call, each exactly once. */
  const flush = useCallback(() => {
    const attempts = session.attempts()
    while (persisted.current < attempts.length) {
      const attempt = attempts[persisted.current++]
      void window.lexichord.recordAttempt(attempt).then((result) => {
        if (!result.ok) setError(result.message)
      })
    }
  }, [session])

  const finish = useCallback(() => {
    if (finished.current) return
    finished.current = true
    flush()
    onDoneRef.current(session.summary())
  }, [flush, session])

  const afterAction = useCallback(() => {
    flush()
    rerender()
    if (session.isFinished()) finish()
  }, [flush, finish, session])

  useEffect(() => {
    const api = window.lexichord
    const offStroke = api.onStroke((stroke) => {
      const result = session.feed(stroke)
      if (result === 'ignored') return
      setFeedback(result === 'wrong' ? wrongFeedback(stroke) : FEEDBACK[result])
      afterAction()
    })
    const offStatus = api.onStatus((status) => {
      if (status === 'connected') session.resume()
      else session.pause()
      setDisconnected(status !== 'connected')
    })
    void api.deviceState().then((result) => {
      if (result.ok && result.value.status !== 'connected') {
        session.pause()
        setDisconnected(true)
      }
    })
    return () => {
      offStroke()
      offStatus()
    }
  }, [session, afterAction])

  const timed = session.timeLeftMs() !== null
  useEffect(() => {
    if (!timed) return
    const id = setInterval(() => {
      rerender()
      if (session.isFinished()) finish()
    }, 250)
    return () => clearInterval(id)
  }, [timed, session, finish])

  function reveal(): void {
    if (session.isFinished()) return
    setFeedback(`The answer is ${formatOutline(session.reveal())}`)
    afterAction()
  }

  const card = session.current()
  const { correct, missed, wordsShown } = session.summary()
  const timeLeft = session.timeLeftMs()

  return (
    <section className="quiz-run" aria-label="Quiz">
      <p className="quiz-progress">
        Words shown: {wordsShown} · Correct: {correct} · Missed: {missed}
        {timeLeft !== null && <> · Time left: {formatTime(timeLeft)}</>}
      </p>
      <p>Stroke the outline for:</p>
      <h2 className="prompt-word">{card?.word}</h2>
      <div role="status" aria-live="polite" className="feedback">
        {feedback}
      </div>
      {disconnected && <p role="alert">Reconnect your machine to continue.</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={reveal}>
        Reveal answer
      </button>
      <button type="button" onClick={finish}>
        End session
      </button>
    </section>
  )
}

export function Quiz(): React.JSX.Element {
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' })
  const runCounter = useRef(0)

  /** Shows the summary at once, then saves the run (if it had any attempts) and updates the screen. */
  function finishRun(running: Extract<Phase, { kind: 'running' }>, summary: Summary): void {
    const { choice, startedAt } = running
    const runId = ++runCounter.current
    const minutes = choice.mode === 'timed' ? choice.minutes : null
    setPhase({ kind: 'summary', summary, runId, minutes, isBest: null, saveError: null })
    if (summary.total === 0) return
    const update = (patch: { isBest?: boolean; saveError?: string }): void =>
      setPhase((current) =>
        current.kind === 'summary' && current.runId === runId ? { ...current, ...patch } : current
      )
    void window.lexichord
      .saveQuizRun({
        startedAt,
        mode: choice.mode,
        durationSec: minutes === null ? null : minutes * 60,
        listId: choice.listId,
        kind: choice.kind,
        wordsShown: summary.wordsShown,
        correct: summary.correct,
        missed: summary.missed,
        elapsedMs: summary.elapsedMs
      })
      .then((result) => update(result.ok ? { isBest: result.value.isBest } : { saveError: result.message }))
  }

  async function start(choice: QuizChoice): Promise<void> {
    const result = await window.lexichord.cardsForQuiz(
      choice.listId,
      choice.onlyDue,
      choice.mode === 'timed' ? WHOLE_POOL : choice.length,
      choice.kind
    )
    if (!result.ok) return setPhase({ kind: 'setup', message: result.message })
    if (result.value.length === 0) {
      return setPhase({
        kind: 'setup',
        message: choice.onlyDue
          ? 'Nothing to quiz: no entries are due right now. Untick "Only entries that are due" to practice anyway.'
          : 'Nothing to quiz: there are no entries here yet.'
      })
    }
    const session = new QuizSession(
      {
        mode: choice.mode,
        cards: result.value,
        length: choice.length,
        shuffle: choice.shuffle,
        timeLimitMs: choice.mode === 'timed' ? choice.minutes * 60_000 : undefined
      },
      () => Date.now()
    )
    setPhase({ kind: 'running', session, choice, startedAt: new Date().toISOString() })
  }

  if (phase.kind === 'running') {
    return (
      <QuizRunner
        session={phase.session}
        onDone={(summary) => finishRun(phase, summary)}
      />
    )
  }
  if (phase.kind === 'summary') {
    return (
      <QuizSummary
        summary={phase.summary}
        isBest={phase.isBest}
        minutes={phase.minutes}
        saveError={phase.saveError}
        onNewSession={() => setPhase({ kind: 'setup' })}
      />
    )
  }
  return <QuizSetup message={phase.message} onStart={(choice) => void start(choice)} />
}
