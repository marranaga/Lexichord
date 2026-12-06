import { useCallback, useEffect, useState } from 'react'
import type { Entry, EntryKind, List } from '@core/library/types'
import type { ImportSummary } from '../../../shared/api'
import { matchesQuery } from '@core/library/search'
import { EntryForm } from './EntryForm'
import { EntryList } from './EntryList'
import { ListsPanel } from './ListsPanel'
import { PloverImport } from './PloverImport'

const MAX_SHOWN_IMPORT_ERRORS = 10
const PAGE_SIZE = 25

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
  /** The add/edit page: null for the library, an entry to edit, or 'new'. */
  const [formFor, setFormFor] = useState<Entry | 'new' | null>(null)
  const [draftQuery, setDraftQuery] = useState('')
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [importErrors, setImportErrors] = useState<ImportSummary['errors']>([])
  const [showDictionary, setShowDictionary] = useState(false)
  /** Zero-based page of the filtered entries. */
  const [page, setPage] = useState(0)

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
  const inScope = entries.filter(
    (e) =>
      (selectedListId === null || e.listIds.includes(selectedListId)) &&
      (kind === 'all' || e.isBrief === (kind === 'briefs'))
  )
  const visible = inScope.filter((e) => matchesQuery(e.word, query))
  const searching = query.trim() !== ''
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  // Clamped so deleting the last entry on a page doesn't strand you on an empty one.
  const currentPage = Math.min(page, pageCount - 1)
  const firstShown = currentPage * PAGE_SIZE
  const pageEntries = visible.slice(firstShown, firstShown + PAGE_SIZE)

  async function saved(): Promise<void> {
    setFormFor(null)
    await reload()
  }

  function search(event: React.FormEvent): void {
    event.preventDefault()
    setQuery(draftQuery)
    setPage(0)
  }

  function clearSearch(): void {
    setDraftQuery('')
    setQuery('')
    setPage(0)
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

  if (formFor !== null) {
    return (
      <div className="entry-page">
        <EntryForm
          key={formFor === 'new' ? 'new' : formFor.id}
          lists={lists}
          entry={formFor === 'new' ? null : formFor}
          defaultListIds={selected ? [selected.id] : []}
          onSaved={() => void saved()}
          onCancel={() => setFormFor(null)}
        />
      </div>
    )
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
        onSelect={(id) => {
          setSelectedListId(id)
          setPage(0)
        }}
        onChanged={reload}
      />
      <main>
        <header className="page-head">
          <h2>{selected ? selected.name : 'All entries'}</h2>
          <p className="subtitle">
            {plural(inScope.length, 'word', 'words')}
            {lists.length > 0 && !selected ? ` across ${plural(lists.length, 'list', 'lists')}` : ''}
          </p>
        </header>
        <div className="toolbar">
          <button type="button" className="primary" onClick={() => setFormFor('new')}>
            Add an entry
          </button>
          <button type="button" className="secondary" onClick={() => void importCsv()}>
            Import CSV
          </button>
          <button type="button" className="secondary" onClick={() => void exportCsv()}>
            Export CSV
          </button>
          <button type="button" className="secondary" onClick={() => setShowDictionary(true)}>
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
        <form className="search-bar" role="search" onSubmit={search}>
          <label htmlFor="library-search">Search</label>
          <input
            id="library-search"
            type="search"
            value={draftQuery}
            placeholder="cat, ca*, *ing"
            onChange={(e) => setDraftQuery(e.target.value)}
          />
          <button type="submit">Search</button>
          {(searching || draftQuery !== '') && (
            <button type="button" onClick={clearSearch}>
              Clear search
            </button>
          )}
        </form>
        <div className="kind-filter">
          <label htmlFor="entry-kind">Show</label>
          <select id="entry-kind" value={kind} onChange={(e) => {
              setKind(e.target.value as EntryKind)
              setPage(0)
            }}>
            <option value="all">Words and briefs</option>
            <option value="words">Words only</option>
            <option value="briefs">Briefs only</option>
          </select>
        </div>
        {searching && (
          <p role="status">
            {plural(visible.length, 'entry', 'entries')} match “{query.trim()}”.
          </p>
        )}
        <EntryList
          entries={pageEntries}
          lists={lists}
          emptyText={
            searching
              ? 'No entries match your search.'
              : inScope.length === 0 && entries.length === 0
                ? 'No entries yet. Choose “Add an entry” to start.'
                : 'No entries here.'
          }
          onEdit={setFormFor}
          onChanged={reload}
        />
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
              <span className="hint">
                {' '}
                · {firstShown + 1}–{firstShown + pageEntries.length} of {visible.length}
              </span>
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
      </main>
    </div>
  )
}
