import { useRef, useState } from 'react'
import type { Entry, List } from '@core/library/types'
import { formatOutline, parseOutline, type Outline } from '@core/steno/keys'

interface Props {
  lists: List[]
  /** The entry being edited, or null to add a new one. */
  entry: Entry | null
  /** Lists ticked by default when adding. */
  defaultListIds: number[]
  onSaved: () => void
  onCancel: () => void
}

interface Row {
  key: number
  text: string
}

type Parsed = { ok: true; outlines: Outline[] } | { ok: false; message: string }

/** The filled-in rows as outlines, the preferred one first. */
function parseRows(rows: Row[], preferredKey: number): Parsed {
  const filled = rows.filter((row) => row.text.trim() !== '')
  if (filled.length === 0) return { ok: false, message: 'Enter at least one outline.' }
  // A blank preferred row falls back to the first filled one.
  const preferred = filled.find((row) => row.key === preferredKey) ?? filled[0]
  const ordered = [preferred, ...filled.filter((row) => row !== preferred)]
  const outlines: Outline[] = []
  for (const row of ordered) {
    const text = row.text.trim()
    const outline = parseOutline(text)
    if (outline === null) {
      return {
        ok: false,
        message: `Not a valid outline: "${text}". Use steno keys such as KAT, with / between strokes.`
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
  const nextKey = useRef(0)
  const newRow = (text = ''): Row => ({ key: nextKey.current++, text })

  const [word, setWord] = useState(entry?.word ?? '')
  const [rows, setRows] = useState<Row[]>(() =>
    entry && entry.outlines.length > 0 ? entry.outlines.map((o) => newRow(formatOutline(o))) : [newRow()]
  )
  const [chosenKey, setChosenKey] = useState<number | null>(null)
  const [isBrief, setIsBrief] = useState(entry?.isBrief ?? false)
  const [listIds, setListIds] = useState<number[]>(entry?.listIds ?? defaultListIds)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Until one is ticked (or if its row was removed), the first row is the preferred one.
  const preferredKey = rows.some((row) => row.key === chosenKey) ? chosenKey : rows[0].key

  function setText(key: number, text: string): void {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, text } : row)))
  }

  function addRow(): void {
    setRows((current) => [...current, newRow()])
  }

  function removeRow(key: number): void {
    setRows((current) => current.filter((row) => row.key !== key))
  }

  function toggleList(id: number, checked: boolean): void {
    setListIds((current) => (checked ? [...current, id] : current.filter((x) => x !== id)))
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    const parsed = parseRows(rows, preferredKey as number)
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
    onSaved()
  }

  return (
    <form className="entry-form" onSubmit={(e) => void submit(e)}>
      <h2>{entry ? `Edit “${entry.word}”` : 'Add an entry'}</h2>
      <div>
        <label htmlFor="entry-word">Word</label>
        <input id="entry-word" value={word} onChange={(e) => setWord(e.target.value)} />
      </div>

      <fieldset className="outline-rows">
        <legend>
          Outlines <span className="hint">(tick the preferred one)</span>
        </legend>
        {rows.map((row, i) => (
          <div key={row.key} className="outline-row">
            <input
              aria-label={`Outline ${i + 1}`}
              value={row.text}
              placeholder="KAT or KA/T"
              spellCheck={false}
              onChange={(e) => setText(row.key, e.target.value)}
            />
            <input
              type="checkbox"
              className="preferred"
              aria-label={`Outline ${i + 1} is preferred`}
              title="Preferred"
              checked={row.key === preferredKey}
              onChange={() => setChosenKey(row.key)}
            />
            {rows.length > 1 && (
              <button
                type="button"
                aria-label={`Remove outline ${i + 1}`}
                onClick={() => removeRow(row.key)}
              >
                ×
              </button>
            )}
          </div>
        ))}
        <button type="button" aria-label="Add another outline" onClick={addRow}>
          +
        </button>
      </fieldset>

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
      <div className="form-actions">
        <button type="submit" disabled={saving}>
          {entry ? 'Save changes' : 'Add entry'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
