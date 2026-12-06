import { useEffect, useState } from 'react'
import { isTroublesome, type WordStat } from '@core/quiz/stats'

const PAGE_SIZE = 25

type Order = 'weakest' | 'strongest'

function sortStats(stats: WordStat[], order: Order): WordStat[] {
  const sign = order === 'weakest' ? 1 : -1
  return [...stats].sort(
    (a, b) =>
      sign * (a.accuracy - b.accuracy) || b.attempts - a.attempts || a.word.localeCompare(b.word)
  )
}

export function WordStats(): React.JSX.Element {
  const [stats, setStats] = useState<WordStat[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [order, setOrder] = useState<Order>('weakest')
  const [onlyMissed, setOnlyMissed] = useState(false)
  /** Zero-based page of the sorted, filtered words. */
  const [page, setPage] = useState(0)

  useEffect(() => {
    void window.lexichord.wordStats().then((result) => {
      if (result.ok) setStats(result.value)
      else setError(result.message)
    })
  }, [])

  if (error) return <p role="alert">{error}</p>
  if (stats === null) return <p>Loading…</p>
  if (stats.length === 0) return <p>No words tested yet.</p>

  const visible = sortStats(onlyMissed ? stats.filter(isTroublesome) : stats, order)
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const firstShown = currentPage * PAGE_SIZE
  const shown = visible.slice(firstShown, firstShown + PAGE_SIZE)

  return (
    <div className="word-stats">
      <div className="kind-filter">
        <label htmlFor="word-sort">Sort</label>
        <select
          id="word-sort"
          value={order}
          onChange={(e) => {
            setOrder(e.target.value as Order)
            setPage(0)
          }}
        >
          <option value="weakest">Weakest first</option>
          <option value="strongest">Strongest first</option>
        </select>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={onlyMissed}
            onChange={(e) => {
              setOnlyMissed(e.target.checked)
              setPage(0)
            }}
          />
          Only words I often miss
        </label>
      </div>
      {visible.length === 0 ? (
        <p>No words are being missed often. Nice work.</p>
      ) : (
        <table aria-label="Word accuracy">
          <thead>
            <tr>
              <th>Word</th>
              <th>Attempts</th>
              <th>Correct</th>
              <th>Accuracy</th>
              <th>Last tested</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.entryId}>
                <th scope="row">{s.word}</th>
                <td>{s.attempts}</td>
                <td>{s.correct}</td>
                <td>{Math.round(s.accuracy * 100)}%</td>
                <td>{new Date(s.lastTestedAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pageCount > 1 && (
        <nav className="pager" aria-label="Pages">
          <button
            type="button"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous page
          </button>
          <span>
            Page {currentPage + 1} of {pageCount}
          </span>
          <button
            type="button"
            disabled={currentPage + 1 >= pageCount}
            onClick={() => setPage(currentPage + 1)}
          >
            Next page
          </button>
        </nav>
      )}
    </div>
  )
}
