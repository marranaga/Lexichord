import { useEffect, useState } from 'react'
import type { Mode } from '@core/quiz/session'
import type { QuizRun } from '@core/quiz/stats'

const TOP = 10
const RECENT = 20

const MODE_NAMES: Record<Mode, string> = { timed: 'Timed', smart: 'Smart', sequential: 'Sequential' }

const formatDate = (iso: string): string => new Date(iso).toLocaleString()

/** Timed runs grouped by their length in seconds, shortest first, each group best score first. */
function byDuration(runs: QuizRun[]): { durationSec: number; runs: QuizRun[] }[] {
  const groups = new Map<number, QuizRun[]>()
  for (const run of runs) {
    if (run.durationSec === null) continue
    groups.set(run.durationSec, [...(groups.get(run.durationSec) ?? []), run])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([durationSec, list]) => ({
      durationSec,
      // `runs` arrives newest first and the sort is stable, so ties keep the newer run on top.
      runs: [...list].sort((a, b) => b.score - a.score).slice(0, TOP)
    }))
}

function RunRow({ run, showMode }: { run: QuizRun; showMode: boolean }): React.JSX.Element {
  return (
    <tr>
      <td>{run.score}</td>
      <td>{run.correct}</td>
      <td>{run.missed}</td>
      <td>{run.perMinute}</td>
      {showMode && <td>{MODE_NAMES[run.mode]}</td>}
      <td>{formatDate(run.startedAt)}</td>
    </tr>
  )
}

function RunHead({ showMode }: { showMode: boolean }): React.JSX.Element {
  return (
    <thead>
      <tr>
        <th>Score</th>
        <th>Correct</th>
        <th>Missed</th>
        <th>Per minute</th>
        {showMode && <th>Mode</th>}
        <th>Date</th>
      </tr>
    </thead>
  )
}

export function Scoreboard(): React.JSX.Element {
  const [runs, setRuns] = useState<QuizRun[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.lexichord.listQuizRuns().then((result) => {
      if (result.ok) setRuns(result.value)
      else setError(result.message)
    })
  }, [])

  if (error) return <p role="alert">{error}</p>
  if (runs === null) return <p>Loading…</p>
  if (runs.length === 0) return <p>No quizzes yet. Take a quiz to see your scores here.</p>

  return (
    <div className="scoreboard">
      {byDuration(runs).map(({ durationSec, runs: best }) => {
        const heading = `${durationSec / 60} minute runs`
        return (
          <section key={durationSec} aria-label={heading}>
            <h3>{heading}</h3>
            <table>
              <RunHead showMode={false} />
              <tbody>
                {best.map((run) => (
                  <RunRow key={run.id} run={run} showMode={false} />
                ))}
              </tbody>
            </table>
          </section>
        )
      })}
      <section aria-labelledby="recent-runs-heading">
        <h3 id="recent-runs-heading">Recent runs</h3>
        <table aria-label="Recent runs">
          <RunHead showMode />
          <tbody>
            {runs.slice(0, RECENT).map((run) => (
              <RunRow key={run.id} run={run} showMode />
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
