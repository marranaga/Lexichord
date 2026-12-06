import { useState } from 'react'
import type { Entry, List } from '@core/library/types'
import { formatOutline } from '@core/steno/keys'
import { ConfirmDialog } from './ConfirmDialog'

interface Props {
  entries: Entry[]
  lists: List[]
  /** Shown when there is nothing to list. */
  emptyText: string
  onEdit: (entry: Entry) => void
  onChanged: () => Promise<void>
}

function TrashIcon(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  )
}

export function EntryList({ entries, lists, emptyText, onEdit, onChanged }: Props): React.JSX.Element {
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const [error, setError] = useState<string | null>(null)
  const listName = new Map(lists.map((l) => [l.id, l.name]))

  async function remove(entry: Entry): Promise<void> {
    const result = await window.lexichord.deleteEntry(entry.id)
    setDeleting(null)
    if (!result.ok) return setError(result.message)
    setError(null)
    await onChanged()
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {entries.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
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
              <span className="row-actions">
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Edit ${entry.word}`}
                  onClick={() => onEdit(entry)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="danger"
                  aria-label={`Delete ${entry.word}`}
                  onClick={() => setDeleting(entry)}
                >
                  <TrashIcon /> Delete
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.word}”?`}
          confirmLabel="Confirm delete"
          onConfirm={() => void remove(deleting)}
          onCancel={() => setDeleting(null)}
        >
          <p>This removes the entry and its practice history. It can’t be undone.</p>
        </ConfirmDialog>
      )}
    </>
  )
}
