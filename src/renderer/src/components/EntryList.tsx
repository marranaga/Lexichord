import { useState } from 'react'
import type { Entry, List } from '@core/library/types'
import { formatOutline } from '@core/steno/keys'

interface Props {
  entries: Entry[]
  lists: List[]
  onEdit: (entry: Entry) => void
  onChanged: () => Promise<void>
}

export function EntryList({ entries, lists, onEdit, onChanged }: Props): React.JSX.Element {
  const [confirmingId, setConfirmingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const listName = new Map(lists.map((l) => [l.id, l.name]))

  async function remove(id: number): Promise<void> {
    const result = await window.lexichord.deleteEntry(id)
    if (!result.ok) return setError(result.message)
    setError(null)
    setConfirmingId(null)
    await onChanged()
  }

  if (entries.length === 0) return <p>No entries here yet. Add a word above.</p>

  return (
    <>
      {error && <p role="alert">{error}</p>}
      <ul className="entries" aria-label="Entries">
        {entries.map((entry) => (
          <li key={entry.id}>
            <strong className="word">{entry.word}</strong>
            {entry.isBrief && <span className="badge">brief</span>}
            <ol aria-label={`Outlines for ${entry.word}`} className="outlines">
              {entry.outlines.map((outline, i) => (
                <li key={i}>
                  <code>{formatOutline(outline)}</code>
                  {i === 0 && <span className="badge"> preferred</span>}
                </li>
              ))}
            </ol>
            {entry.listIds.length > 0 && (
              <span className="in-lists">
                In: {entry.listIds.map((id) => listName.get(id)).join(', ')}
              </span>
            )}
            {confirmingId === entry.id ? (
              <span role="group" aria-label={`Confirm deleting ${entry.word}`}>
                Delete “{entry.word}” and its history?{' '}
                <button type="button" onClick={() => void remove(entry.id)}>
                  Confirm delete
                </button>
                <button type="button" onClick={() => setConfirmingId(null)}>
                  Cancel
                </button>
              </span>
            ) : (
              <span className="row-actions">
                <button type="button" aria-label={`Edit ${entry.word}`} onClick={() => onEdit(entry)}>
                  Edit
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${entry.word}`}
                  onClick={() => setConfirmingId(entry.id)}
                >
                  Delete
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
