import { parse } from 'csv-parse/sync'
import { stringify } from 'csv-stringify/sync'
import { formatOutline, parseOutline, type Outline } from '../steno/keys'

/** One word in one list; the same word in several lists is several rows. */
export interface CsvRow {
  word: string
  outlines: Outline[]
  /** Empty when the word is in no list. */
  list: string
  /** Marked as a brief (the optional `brief` column). */
  brief?: boolean
  /** First line of the source row (1-based); set by parseCsv only. */
  line?: number
}

export interface CsvParseError {
  line: number
  message: string
}

const COLUMNS = ['word', 'outlines', 'list', 'brief']
const BRIEF_MARK = 'yes'
const BRIEF_VALUES = new Set(['yes', 'true', '1', 'brief', 'y'])
const OUTLINE_SEPARATOR = '|'
const BYTE_ORDER_MARK = '﻿'

export function exportCsv(rows: readonly CsvRow[]): string {
  const body = stringify(
    rows.map((r) => [r.word, r.outlines.map(formatOutline).join(OUTLINE_SEPARATOR),
      r.list,
      r.brief ? BRIEF_MARK : ''
    ]),
    { header: true, columns: COLUMNS }
  )
  return BYTE_ORDER_MARK + body
}

interface RawRecord {
  record: string[]
  info: { lines: number }
}

function rowFrom(cells: Record<'word' | 'outlines' | 'list' | 'brief', string>, line: number): CsvRow | string {
  const word = cells.word.trim()
  if (word === '') return 'The word is missing.'
  const parts = cells.outlines
    .split(OUTLINE_SEPARATOR)
    .map((p) => p.trim())
    .filter((p) => p !== '')
  if (parts.length === 0) return `The outlines for "${word}" are missing.`
  const outlines: Outline[] = []
  for (const part of parts) {
    const outline = parseOutline(part)
    if (outline === null) return `Not a valid outline for "${word}": "${part}".`
    outlines.push(outline)
  }
  return {
    word,
    outlines,
    list: cells.list.trim(),
    brief: BRIEF_VALUES.has(cells.brief.trim().toLowerCase()),
    line
  }
}

/** Reads rows from CSV text. Never throws; problems come back in `errors` with their line numbers. */
export function parseCsv(text: string): { rows: CsvRow[]; errors: CsvParseError[] } {
  let records: RawRecord[]
  try {
    // With `info: true` each record is { record, info }; csv-parse's typings do not model that.
    records = parse(text, {
      bom: true,
      info: true,
      relax_column_count: true,
      skip_empty_lines: true
    }) as unknown as RawRecord[]
  } catch (error) {
    const { lines, message } = error as { lines?: number; message: string }
    return {
      rows: [],
      errors: [{ line: lines ?? 1, message: `Could not read the file as CSV: ${message}` }]
    }
  }
  if (records.length === 0) return { rows: [], errors: [] }

  const header = records[0].record.map((c) => c.trim().toLowerCase())
  const col = {
    word: header.indexOf('word'),
    outlines: header.indexOf('outlines'),
    list: header.indexOf('list'),
    brief: header.indexOf('brief')
  }
  if (col.word < 0 || col.outlines < 0) {
    return {
      rows: [],
      errors: [
        {
          line: 1,
          message:
            'The first line must name the columns "word" and "outlines" (and optionally "list").'
        }
      ]
    }
  }

  const merged = new Map<string, CsvRow>()
  const errors: CsvParseError[] = []
  for (const { record, info } of records.slice(1)) {
    // info.lines is the line the record ends on; quoted cells can span several lines.
    const line = info.lines - record.reduce((n, cell) => n + cell.split('\n').length - 1, 0)
    const result = rowFrom(
      {
        word: record[col.word] ?? '',
        outlines: record[col.outlines] ?? '',
        list: col.list < 0 ? '' : (record[col.list] ?? ''),
        brief: col.brief < 0 ? '' : (record[col.brief] ?? '')
      },
      line
    )
    if (typeof result === 'string') {
      errors.push({ line, message: result })
      continue
    }
    const key = JSON.stringify([result.word, result.list])
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, result)
      continue
    }
    existing.brief = existing.brief || result.brief
    const known = new Set(existing.outlines.map(formatOutline))
    for (const outline of result.outlines) {
      if (!known.has(formatOutline(outline))) existing.outlines.push(outline)
    }
  }
  return { rows: [...merged.values()], errors }
}
