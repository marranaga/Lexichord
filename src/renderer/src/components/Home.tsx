import { useEffect, useState } from 'react'
import type { Entry, List } from '@core/library/types'
import { isDue } from '@core/srs/scheduler'
import type { DeviceStatus } from '@core/steno/source'

export type Destination = 'library' | 'quiz'

interface Props {
  onNavigate: (to: Destination) => void
}

interface Loaded {
  entries: Entry[]
  lists: List[]
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function Icon({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

const CheckIcon = (): React.JSX.Element => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
)

interface StepProps {
  done: boolean
  title: string
  children: React.ReactNode
}

function Step({ done, title, children }: StepProps): React.JSX.Element {
  return (
    <li className={done ? 'step step-done' : 'step'}>
      <span className="step-mark" aria-hidden="true">
        {done ? <CheckIcon /> : null}
      </span>
      <div>
        <h3>
          {title}
          <span className="visually-hidden">{done ? ' (done)' : ' (to do)'}</span>
        </h3>
        <p>{children}</p>
      </div>
    </li>
  )
}

export function Home({ onNavigate }: Props): React.JSX.Element {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<DeviceStatus>('disconnected')

  useEffect(() => {
    let live = true
    void Promise.all([window.lexichord.listEntries(), window.lexichord.listLists()]).then(
      ([entryResult, listResult]) => {
        if (!live) return
        if (!entryResult.ok) return setError(entryResult.message)
        if (!listResult.ok) return setError(listResult.message)
        setData({ entries: entryResult.value, lists: listResult.value })
      }
    )
    void window.lexichord.deviceState().then((result) => {
      if (live && result.ok) setStatus(result.value.status)
    })
    const off = window.lexichord.onStatus((next) => setStatus(next))
    return () => {
      live = false
      off()
    }
  }, [])

  const now = new Date()
  const total = data?.entries.length ?? 0
  const due = data ? data.entries.filter((e) => isDue(e.srs, now)).length : 0
  const learning = data ? data.entries.filter((e) => e.srs !== null).length : 0
  const briefs = data ? data.entries.filter((e) => e.isBrief).length : 0
  const connected = status === 'connected'
  const hasEntries = total > 0
  const loaded = data !== null

  return (
    <main className="home">
      <section className="hero" aria-labelledby="home-title">
        <p className="eyebrow">Steno flashcards</p>
        <h1 id="home-title">Stroke it until it’s second nature.</h1>
        <p className="lead">
          See a word, stroke its outline on your steno machine, and let Lexichord bring back the
          ones you miss.
        </p>
        <div className="hero-actions">
          <button
            type="button"
            className="cta"
            disabled={!loaded || !hasEntries}
            onClick={() => onNavigate('quiz')}
          >
            {due > 0 ? `Practise ${plural(due, 'word', 'words')} due` : 'Start practising'}
          </button>
          <button type="button" className="secondary" onClick={() => onNavigate('library')}>
            {hasEntries ? 'Open your library' : 'Build your library'}
          </button>
        </div>
        {loaded && !hasEntries && (
          <p className="hint">Add a few words first, then come back to practise.</p>
        )}
      </section>

      {error && <p role="alert">{error}</p>}

      <section aria-label="Your progress">
        <dl className="stats">
          <div className="stat">
            <dt>Due now</dt>
            <dd className={due > 0 ? 'stat-due' : undefined}>{loaded ? due : '–'}</dd>
          </div>
          <div className="stat">
            <dt>In your library</dt>
            <dd>{loaded ? total : '–'}</dd>
          </div>
          <div className="stat">
            <dt>Briefs</dt>
            <dd>{loaded ? briefs : '–'}</dd>
          </div>
          <div className="stat">
            <dt>Lists</dt>
            <dd>{loaded ? data.lists.length : '–'}</dd>
          </div>
        </dl>
      </section>

      <section className="getting-started" aria-labelledby="start-title">
        <h2 id="start-title">Getting started</h2>
        <ol className="steps">
          <Step done={connected} title="Connect your steno machine">
            {connected
              ? 'Your machine is connected and strokes are coming through.'
              : 'Pick its serial port from the bar at the top of the window.'}
          </Step>
          <Step done={hasEntries} title="Add words to practise">
            {hasEntries
              ? `${plural(total, 'entry', 'entries')} ready.`
              : 'Type them in, import a CSV, or pull them from a Plover dictionary.'}
          </Step>
          <Step done={learning > 0} title="Do your first quiz">
            {learning > 0
              ? `You’ve started learning ${plural(learning, 'word', 'words')}.`
              : 'Words you miss come back sooner; words you know come back later.'}
          </Step>
        </ol>
      </section>
    </main>
  )
}
