interface Props {
  summary: {
    total: number
    correct: number
    missed: number
    revealed: number
    averageCorrectMs: number | null
    wordsShown: number
    score: number
    perMinute: number
  }
  /** True when this run beat every earlier run of the same duration; null until known. */
  isBest: boolean | null
  /** Minutes of the timed quiz that was just played, or null for other modes. */
  minutes: number | null
  saveError?: string | null
  onNewSession: () => void
}

export function QuizSummary({
  summary,
  isBest,
  minutes,
  saveError,
  onNewSession
}: Props): React.JSX.Element {
  const accuracy = summary.total === 0 ? 0 : Math.round((summary.correct / summary.total) * 100)
  return (
    <section className="quiz-summary" aria-label="Results">
      <h2>Session complete</h2>
      {isBest && minutes !== null && <p>New best for {minutes} minute runs!</p>}
      <ul>
        <li>Words shown: {summary.wordsShown}</li>
        <li>Attempts: {summary.total}</li>
        <li>Correct: {summary.correct}</li>
        <li>Missed: {summary.missed}</li>
        <li>Revealed: {summary.revealed}</li>
        <li>Accuracy: {accuracy}%</li>
        <li>Score: {summary.score}</li>
        <li>Correct per minute: {summary.perMinute}</li>
        {summary.averageCorrectMs !== null && (
          <li>Average time per correct word: {(summary.averageCorrectMs / 1000).toFixed(1)} s</li>
        )}
      </ul>
      {saveError && <p role="alert">Your run could not be saved: {saveError}</p>}
      <button type="button" onClick={onNewSession}>
        New session
      </button>
    </section>
  )
}
