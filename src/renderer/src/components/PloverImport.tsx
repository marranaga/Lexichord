import { useCallback, useEffect, useRef, useState } from 'react'
import { formatOutline } from '@core/steno/keys'
import type { DictWord } from '@core/io/plover'
import type { DictionaryAddSummary, DictionaryInfo, Result } from '../../../shared/api'

interface Props {
  /** The list new words go into, if one is selected in the library. */
  listId: number | null
  listName: string | null
  /** Called after words were added, so the library can reload. */
  onAdded: () => void
  /** Leaves this screen and returns to the library. */
  onClose: () => void
}

const PAGE_SIZE = 100

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function describeLoaded(info: DictionaryInfo): string {
  const skipped =
    info.skipped > 0
      ? ` (${plural(info.skipped, 'entry', 'entries')} skipped: commands, suffixes and the like)`
      : ''
  return `Loaded ${info.name}: ${plural(info.words, 'word', 'words')}${skipped}. Nothing is in your library until you import it.`
}

function describeAdded(summary: DictionaryAddSummary): string {
  const parts = [`Added ${plural(summary.added, 'word', 'words')}.`]
  if (summary.existing > 0) {
    const verb = summary.existing === 1 ? 'was' : 'were'
    parts.push(`${summary.existing} ${verb} already in your library.`)
  }
  if (summary.missing.length > 0) {
    parts.push(`Not in the dictionary: ${summary.missing.join(', ')}.`)
  }
  return parts.join(' ')
}

export function PloverImport({ listId, listName, onAdded, onClose }: Props): React.JSX.Element {
  const [info, setInfo] = useState<DictionaryInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [words, setWords] = useState<DictWord[]>([])
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirmingAll, setConfirmingAll] = useState(false)
  const [pasted, setPasted] = useState('')
  const latestFetch = useRef(0)

  const fetchPage = useCallback(async (text: string, pageIndex: number) => {
    const ticket = ++latestFetch.current
    const result = await window.lexichord.ploverBrowse(text, pageIndex * PAGE_SIZE, PAGE_SIZE)
    if (ticket !== latestFetch.current) return // a newer request superseded this one
    if (!result.ok) return setError(result.message)
    setWords(result.value.words)
    setTotal(result.value.total)
  }, [])

  useEffect(() => {
    if (info) void fetchPage(query, page)
  }, [info, query, page, fetchPage])

  async function loadDictionary(): Promise<void> {
    setError(null)
    setLoading(true)
    const result = await window.lexichord.ploverLoad()
    setLoading(false)
    if (!result.ok) return setError(result.message)
    if (result.value === null) return // the user cancelled the dialog
    setInfo(result.value)
    setMessage(describeLoaded(result.value))
    setQuery('')
    setPage(0)
    setSelected(new Set())
    setConfirmingAll(false)
  }

  function filter(text: string): void {
    setQuery(text)
    setPage(0)
    setConfirmingAll(false)
  }

  function toggle(word: string): void {
    const next = new Set(selected)
    if (!next.delete(word)) next.add(word)
    setSelected(next)
  }

  const allOnPageSelected = words.length > 0 && words.every((w) => selected.has(w.word))

  function togglePage(): void {
    const next = new Set(selected)
    for (const { word } of words) {
      if (allOnPageSelected) next.delete(word)
      else next.add(word)
    }
    setSelected(next)
  }

  async function finish(request: Promise<Result<DictionaryAddSummary>>): Promise<boolean> {
    setError(null)
    const result = await request
    if (!result.ok) {
      setError(result.message)
      return false
    }
    setMessage(describeAdded(result.value))
    onAdded()
    return true
  }

  async function importSelected(): Promise<void> {
    if (await finish(window.lexichord.ploverAddWords([...selected], listId))) setSelected(new Set())
  }

  async function importAll(): Promise<void> {
    setConfirmingAll(false)
    await finish(window.lexichord.ploverAddMatching(query, listId))
  }

  async function addPasted(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    const typed = pasted
      .split(/\r?\n/)
      .map((w) => w.trim())
      .filter((w) => w !== '')
    if (typed.length === 0) return setError('Enter at least one word.')
    if (await finish(window.lexichord.ploverAddWords(typed, listId))) setPasted('')
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const filtered = query.trim() !== ''
  const allLabel = filtered
    ? `Import all ${total.toLocaleString()} matching`
    : `Import all ${total.toLocaleString()} words`

  return (
    <section className="plover-import" aria-label="Plover dictionary">
      <div className="toolbar">
        <button type="button" onClick={onClose}>
          Back to library
        </button>
        <button type="button" disabled={loading} onClick={() => void loadDictionary()}>
          {info ? 'Load a different dictionary' : 'Load Plover dictionary'}
        </button>
      </div>
      <h2>Import from a Plover dictionary</h2>
      {loading && <p>Loading the dictionary…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}

      {info && (
        <>
          <p className="hint">
            {listName ? `New words go into “${listName}”.` : 'New words are added without a list.'}
          </p>

          <label htmlFor="plover-filter">Filter the dictionary</label>
          <input id="plover-filter" value={query} onChange={(e) => filter(e.target.value)} />
          <p aria-live="polite">
            {filtered
              ? `${plural(total, 'word', 'words')} match “${query.trim()}”.`
              : `${plural(total, 'word', 'words')}.`}
          </p>

          <div className="toolbar">
            <button type="button" disabled={selected.size === 0} onClick={() => void importSelected()}>
              Import selected ({selected.size})
            </button>
            <button type="button" disabled={total === 0} onClick={() => setConfirmingAll(true)}>
              {allLabel}
            </button>
          </div>
          {confirmingAll && (
            <div role="group" aria-label="Confirm importing all">
              <p>
                Add {plural(total, 'word', 'words')} to your library
                {listName ? ` and the list “${listName}”` : ''}? Large dictionaries can take a few
                seconds.
              </p>
              <button type="button" onClick={() => void importAll()}>
                Confirm import
              </button>
              <button type="button" onClick={() => setConfirmingAll(false)}>
                Cancel
              </button>
            </div>
          )}

          {words.length === 0 ? (
            total === 0 && <p>No words match “{query.trim()}”.</p>
          ) : (
            <>
              <label className="select-page">
                <input type="checkbox" checked={allOnPageSelected} onChange={togglePage} />
                Select all on this page
              </label>
              <ul className="search-results" aria-label="Dictionary words">
                {words.map(({ word, outlines }) => (
                  <li key={word}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${word}`}
                      checked={selected.has(word)}
                      onChange={() => toggle(word)}
                    />
                    <strong className="word">{word}</strong>
                    <span className="outlines">
                      {outlines.map((outline, i) => (
                        <code key={i}>{formatOutline(outline)}</code>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
              <nav className="pager" aria-label="Pages">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous page
                </button>
                <span>
                  Page {page + 1} of {pageCount}
                </span>
                <button
                  type="button"
                  disabled={page + 1 >= pageCount}
                  onClick={() => setPage(page + 1)}
                >
                  Next page
                </button>
              </nav>
            </>
          )}

          <form onSubmit={(e) => void addPasted(e)}>
            <label htmlFor="plover-words">Or paste words to add (one per line)</label>
            <textarea
              id="plover-words"
              rows={4}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <button type="submit">Add words</button>
          </form>
        </>
      )}
    </section>
  )
}
