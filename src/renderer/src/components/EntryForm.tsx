import { useState } from 'react'
import type { Entry, List } from '@core/library/types'
import { formatOutline, parseOutline, type Outline } from '@core/steno/keys'

interface Props {
  lists: List[]
  /** The entry being edited, or null to add a new one. */
  entry: Entry | null
  /** Lists ticked by default when adding. */
  defaultListIds: number[]
  onSaved: () => void
  onCancel?: () => void
}

type Parsed = { ok: true; outlines: Outline[] } | { ok: false; message: string }

function parseOutlines(text: string): Parsed {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  if (lines.length === 0) return { ok: false, message: 'Enter at least one outline.' }
  const outlines: Outline[] = []
  for (const line of lines) {
    const outline = parseOutline(line)
    if (outline === null) {
      return {
        ok: false,
        message: `Not a valid outline: "${line}". Use steno keys such as KAT, with / between strokes.`
      }
    }
    outlines.push(outline)
  }
  return { ok: true, outlines }
}

export function EntryForm({
  lists,
  entry,
  defaultListIds,
  onSaved,
  onCancel
}: Props): React.JSX.Element {
  const [word, setWord] = useState(entry?.word ?? '')
  const [outlinesText, setOutlinesText] = useState(
    entry ? entry.outlines.map(formatOutline).join('\n') : ''
  )
  const [isBrief, setIsBrief] = useState(entry?.isBrief ?? false)
  const [listIds, setListIds] = useState<number[]>(entry?.listIds ?? defaultListIds)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function toggleList(id: number, checked: boolean): void {
    setListIds((current) => (checked ? [...current, id] : current.filter((x) => x !== id)))
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    const parsed = parseOutlines(outlinesText)
    if (!parsed.ok) return setError(parsed.message)

    setSaving(true)
    setError(null)
    const api = window.lexichord
    const saved = entry
      ? await api.updateEntry(entry.id, { word, outlines: parsed.outlines, isBrief })
      : await api.addEntry(word, parsed.outlines, listIds, isBrief)
    if (saved.ok && entry) {
      const membership = await api.setMembership(entry.id, listIds)
      if (!membership.ok) {
        setSaving(false)
        return setError(membership.message)
      }
    }
    setSaving(false)
    if (!saved.ok) return setError(saved.message)
    if (!entry) {
      setWord('')
      setOutlinesText('')
      setIsBrief(false)
    }
    onSaved()
  }

  return (
    <form className="entry-form" onSubmit={(e) => void submit(e)}>
      <h3>{entry ? `Edit “${entry.word}”` : 'Add an entry'}</h3>
      <div>
        <label htmlFor="entry-word">Word</label>
        <input id="entry-word" value={word} onChange={(e) => setWord(e.target.value)} />
      </div>
      <div>
        <label htmlFor="entry-outlines">
          Outlines <span className="hint">(one per line; the first is preferred)</span>
        </label>
        <textarea
          id="entry-outlines"
          rows={3}
          value={outlinesText}
          onChange={(e) => setOutlinesText(e.target.value)}
        />
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={isBrief} onChange={(e) => setIsBrief(e.target.checked)} />
        This is a brief <span className="hint">(the word can be a whole phrase)</span>
      </label>
      {lists.length > 0 && (
        <fieldset>
          <legend>Lists</legend>
          {lists.map((list) => (
            <label key={list.id} className="checkbox">
              <input
                type="checkbox"
                checked={listIds.includes(list.id)}
                onChange={(e) => toggleList(list.id, e.target.checked)}
              />
              {list.name}
            </label>
          ))}
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={saving}>
        {entry ? 'Save changes' : 'Add entry'}
      </button>
      {entry && onCancel && (
        <button type="button" onClick={onCancel}>
          Cancel edit
        </button>
      )}
    </form>
  )
}
