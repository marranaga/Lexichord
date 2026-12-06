import { useEffect, useState } from 'react'
import type { EntryKind, List } from '@core/library/types'
import type { Mode } from '@core/quiz/session'

export interface QuizChoice {
  listId: number | null
  kind: EntryKind
  mode: Mode
  length: number
  onlyDue: boolean
  shuffle: boolean
  /** Length of a timed quiz, 1 to 60. */
  minutes: number
}

interface Props {
  onStart: (choice: QuizChoice) => void
  /** Why the last attempt to start did not begin a quiz. */
  message?: string | null
}

const MODE_LABELS: Record<Mode, string> = {
  timed: 'Timed quiz (as many as you can)',
  smart: 'Smart queue (missed words come back)',
  sequential: 'Sequential run'
}

const MAX_MINUTES = 60

/** A positive whole number from a text field, or the fallback when it is blank or invalid. */
function positiveInt(text: string, fallback: number): number {
  const n = Math.floor(Number(text))
  return Number.isFinite(n) && n >= 1 ? n : fallback
}

export function QuizSetup({ onStart, message }: Props): React.JSX.Element {
  const [lists, setLists] = useState<List[]>([])
  const [listId, setListId] = useState('')
  const [kind, setKind] = useState<EntryKind>('all')
  const [mode, setMode] = useState<Mode>('timed')
  const [length, setLength] = useState('20')
  const [onlyDue, setOnlyDue] = useState(false)
  const [shuffle, setShuffle] = useState(true)
  const [minutes, setMinutes] = useState('1')

  useEffect(() => {
    void window.lexichord.listLists().then((result) => {
      if (result.ok) setLists(result.value)
    })
  }, [])

  /** A timed quiz draws from every word, so only the other modes default to due words. */
  function changeMode(next: Mode): void {
    setMode(next)
    setOnlyDue(next !== 'timed')
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault()
    onStart({
      listId: listId === '' ? null : Number(listId),
      kind,
      mode,
      length: positiveInt(length, 20),
      onlyDue,
      shuffle,
      minutes: Math.min(MAX_MINUTES, positiveInt(minutes, 1))
    })
  }

  return (
    <form className="quiz-setup" onSubmit={submit}>
      <h2>Start a quiz</h2>
      <label htmlFor="quiz-list">List</label>
      <select id="quiz-list" value={listId} onChange={(e) => setListId(e.target.value)}>
        <option value="">All entries</option>
        {lists.map((list) => (
          <option key={list.id} value={list.id}>
            {list.name}
          </option>
        ))}
      </select>

      <label htmlFor="quiz-kind">Practise</label>
      <select id="quiz-kind" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>
        <option value="all">Words and briefs</option>
        <option value="words">Words only</option>
        <option value="briefs">Briefs only</option>
      </select>

      <label htmlFor="quiz-mode">Mode</label>
      <select id="quiz-mode" value={mode} onChange={(e) => changeMode(e.target.value as Mode)}>
        {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
          <option key={m} value={m}>
            {MODE_LABELS[m]}
          </option>
        ))}
      </select>

      {mode === 'timed' ? (
        <>
          <label htmlFor="quiz-time">Duration (minutes)</label>
          <input
            id="quiz-time"
            type="number"
            min={1}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </>
      ) : (
        <>
          <label htmlFor="quiz-length">Session length</label>
          <input
            id="quiz-length"
            type="number"
            min={1}
            value={length}
            onChange={(e) => setLength(e.target.value)}
          />
        </>
      )}

      <label className="checkbox">
        <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} />
        Only entries that are due
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} />
        Shuffle
      </label>

      {message && <p role="alert">{message}</p>}
      <button type="submit">Start quiz</button>
    </form>
  )
}
