import { useState } from 'react'
import type { List } from '@core/library/types'

interface Props {
  lists: List[]
  selectedId: number | null
  onSelect: (id: number | null) => void
  onChanged: () => Promise<void>
}

export function ListsPanel({ lists, selectedId, onSelect, onChanged }: Props): React.JSX.Element {
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const selected = lists.find((l) => l.id === selectedId)

  function select(id: number | null): void {
    setRenaming(null)
    setConfirmingDelete(false)
    setError(null)
    onSelect(id)
  }

  async function add(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    const result = await window.lexichord.createList(newName)
    if (!result.ok) return setError(result.message)
    setError(null)
    setNewName('')
    await onChanged()
  }

  async function rename(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (!selected || renaming === null) return
    const result = await window.lexichord.renameList(selected.id, renaming)
    if (!result.ok) return setError(result.message)
    setError(null)
    setRenaming(null)
    await onChanged()
  }

  async function remove(): Promise<void> {
    if (!selected) return
    const result = await window.lexichord.deleteList(selected.id)
    if (!result.ok) return setError(result.message)
    setConfirmingDelete(false)
    onSelect(null)
    await onChanged()
  }

  return (
    <aside className="lists-panel">
      <nav aria-label="Lists">
        <ul>
          <li>
            <button
              type="button"
              aria-current={selectedId === null ? 'true' : undefined}
              onClick={() => select(null)}
            >
              All entries
            </button>
          </li>
          {lists.map((list) => (
            <li key={list.id}>
              <button
                type="button"
                aria-current={selectedId === list.id ? 'true' : undefined}
                onClick={() => select(list.id)}
              >
                {list.name}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <form onSubmit={(e) => void add(e)}>
        <label htmlFor="new-list-name">New list name</label>
        <input
          id="new-list-name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit">Add list</button>
      </form>

      {selected && renaming === null && !confirmingDelete && (
        <div className="list-actions">
          <button type="button" onClick={() => setRenaming(selected.name)}>
            Rename list
          </button>
          <button type="button" onClick={() => setConfirmingDelete(true)}>
            Delete list
          </button>
        </div>
      )}

      {selected && renaming !== null && (
        <form onSubmit={(e) => void rename(e)}>
          <label htmlFor="rename-list">List name</label>
          <input
            id="rename-list"
            value={renaming}
            onChange={(e) => setRenaming(e.target.value)}
          />
          <button type="submit">Save name</button>
          <button type="button" onClick={() => setRenaming(null)}>
            Cancel
          </button>
        </form>
      )}

      {selected && confirmingDelete && (
        <div role="group" aria-label={`Confirm deleting ${selected.name}`}>
          <p>Delete the list “{selected.name}”? Its entries are kept.</p>
          <button type="button" onClick={() => void remove()}>
            Confirm delete list
          </button>
          <button type="button" onClick={() => setConfirmingDelete(false)}>
            Cancel
          </button>
        </div>
      )}

      {error && <p role="alert">{error}</p>}
    </aside>
  )
}
