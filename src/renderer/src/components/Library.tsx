import { useCallback, useEffect, useState } from 'react'
import type { Entry, EntryKind, List } from '@core/library/types'
import type { ImportSummary } from '../../../shared/api'
import { EntryForm } from './EntryForm'
import { EntryList } from './EntryList'
import { ListsPanel } from './ListsPanel'
import { PloverImport } from './PloverImport'

const MAX_SHOWN_IMPORT_ERRORS = 10

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function describeImport(summary: ImportSummary): string {
  const parts = [`Imported ${plural(summary.added, 'entry', 'entries')}`]
  if (summary.listsCreated > 0) parts.push(`created ${plural(summary.listsCreated, 'list', 'lists')}`)
  if (summary.skipped > 0) {
    const toLists = summary.addedToLists > 0 ? ` (${summary.addedToLists} added to lists)` : ''
    parts.push(`skipped ${summary.skipped} already in your library${toLists}`)
  }
  return `${parts.join('; ')}.`
}

export function Library(): React.JSX.Element {
  const [entries, setEntries] = useState<Entry[]>([])
  const [lists, setLists] = useState<List[]>([])
  const [selectedListId, setSelectedListId] = useState<number | null>(null)
  const [kind, setKind] = useState<EntryKind>('all')
  const [editing, setEditing] = useState<Entry | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [importErrors, setImportErrors] = useState<ImportSummary['errors']>([])
  const [showDictionary, setShowDictionary] = useState(false)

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
  const visible = entries.filter(
    (e) =>
      (selectedListId === null || e.listIds.includes(selectedListId)) &&
      (kind === 'all' || e.isBrief === (kind === 'briefs'))
  )

  async function saved(): Promise<void> {
    setEditing(null)
    await reload()
  }

  function clearMessages(): void {
    setError(null)
    setNotice(null)
    setImportErrors([])
  }

  async function importCsv(): Promise<void> {
    clearMessages()
    const result = await window.lexichord.importCsvFile()
    if (!result.ok) return setError(result.message)
    if (result.value === null) return // the user cancelled the dialog
    setNotice(describeImport(result.value))
    setImportErrors(result.value.errors)
    await reload()
  }

  async function exportCsv(): Promise<void> {
    clearMessages()
    const result = await window.lexichord.exportCsvFile(selected ? selected.id : null)
    if (!result.ok) return setError(result.message)
    if (result.value.saved) setNotice('Saved the CSV file.')
  }

  if (showDictionary) {
    return (
      <PloverImport
        listId={selected ? selected.id : null}
        listName={selected ? selected.name : null}
        onAdded={() => void reload()}
        onClose={() => setShowDictionary(false)}
      />
    )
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
        <div className="toolbar">
          <button type="button" onClick={() => void importCsv()}>
            Import CSV
          </button>
          <button type="button" onClick={() => void exportCsv()}>
            Export CSV
          </button>
          <button type="button" onClick={() => setShowDictionary(true)}>
            Import from a Plover dictionary
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {importErrors.length > 0 && (
          <div role="alert">
            <p>{plural(importErrors.length, 'row', 'rows')} could not be imported:</p>
            <ul>
              {importErrors.slice(0, MAX_SHOWN_IMPORT_ERRORS).map((e, i) => (
                <li key={i}>
                  Line {e.line}: {e.message}
                </li>
              ))}
            </ul>
            {importErrors.length > MAX_SHOWN_IMPORT_ERRORS && (
              <p>…and {importErrors.length - MAX_SHOWN_IMPORT_ERRORS} more.</p>
            )}
          </div>
        )}
        <EntryForm
          key={editing?.id ?? 'new'}
          lists={lists}
          entry={editing}
          defaultListIds={selected ? [selected.id] : []}
          onSaved={() => void saved()}
          onCancel={() => setEditing(null)}
        />
        <div className="kind-filter">
          <label htmlFor="entry-kind">Show</label>
          <select id="entry-kind" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>
            <option value="all">Words and briefs</option>
            <option value="words">Words only</option>
            <option value="briefs">Briefs only</option>
          </select>
        </div>
        <EntryList entries={visible} lists={lists} onEdit={setEditing} onChanged={reload} />
      </main>
    </div>
  )
}
