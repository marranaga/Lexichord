import { useCallback, useEffect, useState } from 'react'
import type { Entry, List } from '@core/library/types'
import { EntryForm } from './EntryForm'
import { EntryList } from './EntryList'
import { ListsPanel } from './ListsPanel'

export function Library(): React.JSX.Element {
  const [entries, setEntries] = useState<Entry[]>([])
  const [lists, setLists] = useState<List[]>([])
  const [selectedListId, setSelectedListId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Entry | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [entryResult, listResult] = await Promise.all([
      window.lexichord.listEntries(),
      window.lexichord.listLists()
    ])
    if (entryResult.ok) setEntries(entryResult.value)
    if (listResult.ok) setLists(listResult.value)
    const failure = [entryResult, listResult].find((r) => !r.ok)
    setError(failure && !failure.ok ? failure.message : null)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const selected = lists.find((l) => l.id === selectedListId)
  const visible =
    selectedListId === null ? entries : entries.filter((e) => e.listIds.includes(selectedListId))

  async function saved(): Promise<void> {
    setEditing(null)
    await reload()
  }

  return (
    <div className="library">
      <ListsPanel
        lists={lists}
        selectedId={selected ? selected.id : null}
        onSelect={setSelectedListId}
        onChanged={reload}
      />
      <main>
        <h2>{selected ? selected.name : 'All entries'}</h2>
        {error && <p role="alert">{error}</p>}
        <EntryForm
          key={editing?.id ?? 'new'}
          lists={lists}
          entry={editing}
          defaultListIds={selected ? [selected.id] : []}
          onSaved={() => void saved()}
          onCancel={() => setEditing(null)}
        />
        <EntryList entries={visible} lists={lists} onEdit={setEditing} onChanged={reload} />
      </main>
    </div>
  )
}
