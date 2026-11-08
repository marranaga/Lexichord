import { formatOutline, parseOutline, type Outline } from '../steno/keys'

/** Translation -> outlines for it, shortest first. */
export type PloverDict = Map<string, Outline[]>

export interface DictWord {
  word: string
  outlines: Outline[]
}

export type PloverParseResult =
  | { ok: true; dict: PloverDict; /** Entries left out: commands, suffixes, bad outlines, non-text values. */ skipped: number }
  | { ok: false; message: string }

/** Real dictionaries list many outlines for common words; a handful is plenty to learn from. */
export const MAX_OUTLINES_PER_WORD = 8

/**
 * Whether a dictionary translation is a word or phrase worth drilling. Plover dictionaries also hold
 * commands ({PLOVER:...}), suffixes ({^s}), glue ({&a}), and retro meta (=...), which are not words.
 */
export function isImportable(translation: string): boolean {
  const text = translation.trim()
  if (text === '') return false
  if (text.includes('{') || text.includes('=')) return false
  if (/\p{C}/u.test(text)) return false
  // "a" and "I" are real words; a lone punctuation mark or digit is not.
  if ([...text].length === 1 && !/\p{L}/u.test(text)) return false
  return true
}

const byStrokeCountThenLength = (a: Outline, b: Outline): number =>
  a.length - b.length || formatOutline(a).length - formatOutline(b).length

/** Reads a Plover JSON dictionary. Never throws; a file that is not a dictionary comes back as `ok: false`. */
export function parsePloverDict(json: string): PloverParseResult {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch (error) {
    return { ok: false, message: `That file is not valid JSON: ${(error as Error).message}` }
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return {
      ok: false,
      message: 'That does not look like a Plover dictionary (expected a JSON object of outlines).'
    }
  }

  const dict: PloverDict = new Map()
  let skipped = 0
  for (const [key, value] of Object.entries(data)) {
    if (typeof value !== 'string' || !isImportable(value)) {
      skipped++
      continue
    }
    const outline = parseOutline(key)
    if (outline === null) {
      skipped++
      continue
    }
    const word = value.trim()
    const outlines = dict.get(word)
    if (outlines) outlines.push(outline)
    else dict.set(word, [outline])
  }
  for (const [word, outlines] of dict) {
    // Array.prototype.sort is stable, so equally short outlines keep their file order.
    dict.set(word, outlines.sort(byStrokeCountThenLength).slice(0, MAX_OUTLINES_PER_WORD))
  }
  return { ok: true, dict, skipped }
}

/** Words containing the query: exact matches first, then prefixes, then the rest; shorter words first. */
export function searchDict(dict: PloverDict, query: string, limit: number): DictWord[] {
  const needle = query.trim().toLowerCase()
  if (needle === '' || limit <= 0) return []

  const hits: { word: string; lower: string; rank: number }[] = []
  for (const word of dict.keys()) {
    const lower = word.toLowerCase()
    const at = lower.indexOf(needle)
    if (at === -1) continue
    hits.push({ word, lower, rank: lower === needle ? 0 : at === 0 ? 1 : 2 })
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.word.length - b.word.length ||
      (a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0) ||
      (a.word < b.word ? -1 : a.word > b.word ? 1 : 0)
  )
  return hits.slice(0, limit).map(({ word }) => ({ word, outlines: dict.get(word) as Outline[] }))
}

/** Looks up pasted words: exact spelling first, then ignoring case. Keeps the dictionary's spelling. */
export function selectWords(
  dict: PloverDict,
  words: readonly string[]
): { found: DictWord[]; missing: string[] } {
  let byLowercase: Map<string, string> | null = null // built only if a case fallback is needed
  const found: DictWord[] = []
  const missing: string[] = []
  const seen = new Set<string>()

  for (const raw of words) {
    const wanted = raw.trim()
    if (wanted === '') continue
    let word = dict.has(wanted) ? wanted : undefined
    if (word === undefined) {
      byLowercase ??= new Map([...dict.keys()].reverse().map((w) => [w.toLowerCase(), w]))
      word = byLowercase.get(wanted.toLowerCase())
    }
    const key = word ?? `missing:${wanted}`
    if (seen.has(key)) continue
    seen.add(key)
    if (word === undefined) missing.push(wanted)
    else found.push({ word, outlines: dict.get(word) as Outline[] })
  }
  return { found, missing }
}
