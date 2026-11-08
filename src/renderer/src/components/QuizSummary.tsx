interface Props {
  summary: { total: number; correct: number; missed: number; revealed: number }
  onNewSession: () => void
}

export function QuizSummary({ summary, onNewSession }: Props): React.JSX.Element {
  const accuracy = summary.total === 0 ? 0 : Math.round((summary.correct / summary.total) * 100)
  return (
    <section className="quiz-summary" aria-label="Results">
      <h2>Session complete</h2>
      <ul>
        <li>Attempts: {summary.total}</li>
        <li>Correct: {summary.correct}</li>
        <li>Missed: {summary.missed}</li>
        <li>Revealed: {summary.revealed}</li>
        <li>Accuracy: {accuracy}%</li>
      </ul>
      <button type="button" onClick={onNewSession}>
        New session
      </button>
    </section>
  )
}
