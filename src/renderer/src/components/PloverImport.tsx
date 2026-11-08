import { useRef, useState } from 'react'
import { formatOutline } from '@core/steno/keys'
import type { DictWord } from '@core/io/plover'
import type { DictionaryAddSummary, DictionaryInfo } from '../../../shared/api'

interface Props {
  /** The list new words go into, if one is selected in the library. */
  listId: number | null
  listName: string | null
  /** Called after words were added, so the library can reload. */
  onAdded: () => void
}

const SEARCH_LIMIT = 20

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function describeLoaded(info: DictionaryInfo): string {
  const skipped =
    info.skipped > 0
      ? ` (${plural(info.skipped, 'entry', 'entries')} skipped: commands, suffixes and the like)`
      : ''
  return `Loaded ${info.name}: ${plural(info.words, 'word', 'words')}${skipped}.`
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

export function PloverImport({ listId, listName, onAdded }: Props): React.JSX.Element {
  const [info, setInfo] = useState<DictionaryInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<DictWord[] | null>(null)
  const [pasted, setPasted] = useState('')
  const latestSearch = useRef(0)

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
    setResults(null)
  }

  async function search(text: string): Promise<void> {
    setQuery(text)
    const ticket = ++latestSearch.current
    if (text.trim() === '') return setResults(null)
    const result = await window.lexichord.ploverSearch(text, SEARCH_LIMIT)
    if (ticket !== latestSearch.current) return // a newer search superseded this one
    if (!result.ok) return setError(result.message)
    setResults(result.value)
  }

  async function addWords(words: string[]): Promise<boolean> {
    setError(null)
    const result = await window.lexichord.ploverAddWords(words, listId)
    if (!result.ok) {
      setError(result.message)
      return false
    }
    setMessage(describeAdded(result.value))
    onAdded()
    return true
  }

  async function addPasted(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    const words = pasted
      .split(/\r?\n/)
      .map((w) => w.trim())
      .filter((w) => w !== '')
    if (words.length === 0) return setError('Enter at least one word.')
    if (await addWords(words)) setPasted('')
  }

  return (
    <section className="plover-import" aria-label="Plover dictionary">
      <button type="button" disabled={loading} onClick={() => void loadDictionary()}>
        {info ? 'Load a different dictionary' : 'Load Plover dictionary'}
      </button>
      {loading && <p>Loading the dictionary…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}

      {info && (
        <>
          <p className="hint">
            {listName ? `New words go into “${listName}”.` : 'New words are added without a list.'}
          </p>

          <label htmlFor="plover-search">Search the dictionary</label>
          <input
            id="plover-search"
            value={query}
            onChange={(e) => void search(e.target.value)}
          />
          {results !== null && results.length === 0 && <p>No words match “{query.trim()}”.</p>}
          {results !== null && results.length > 0 && (
            <ul className="search-results" aria-label="Search results">
              {results.map(({ word, outlines }) => (
                <li key={word}>
                  <strong className="word">{word}</strong>
                  <span className="outlines">
                    {outlines.map((outline, i) => (
                      <code key={i}>{formatOutline(outline)}</code>
                    ))}
                  </span>
                  <button
                    type="button"
                    aria-label={`Add ${word}`}
                    onClick={() => void addWords([word])}
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={(e) => void addPasted(e)}>
            <label htmlFor="plover-words">Words to add (one per line)</label>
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
