import { exportCsv, parseCsv, type CsvRow } from '../core/io/csv'
import { formatOutline, type Outline } from '../core/steno/keys'
import type { ImportSummary } from '../shared/api'
import { LibraryError, type LibraryRepo } from './db/repo'

/** The whole library, or one list, as CSV text with one row per (word, list). */
export function exportCsvText(repo: LibraryRepo, listId: number | null): string {
  const lists = new Map(repo.listLists().map((l) => [l.id, l.name]))
  if (listId !== null && !lists.has(listId)) throw new LibraryError('not_found', 'No such list')

  const rows: CsvRow[] = []
  for (const entry of repo.listEntries(listId ?? undefined)) {
    const names =
      listId === null
        ? entry.listIds.map((id) => lists.get(id) as string).sort()
        : [lists.get(listId) as string]
    for (const list of names.length > 0 ? names : ['']) {
      rows.push({ word: entry.word, outlines: entry.outlines, list })
    }
  }
  return exportCsv(rows)
}

interface WordGroup {
  outlines: Outline[]
  lists: string[]
  line: number
}

/**
 * Adds the words in CSV text that are not in the library yet. Words already there are left alone,
 * so importing the same file twice changes nothing the second time.
 */
export function importCsvText(repo: LibraryRepo, text: string): ImportSummary {
  const { rows, errors } = parseCsv(text)

  // A word under several lists arrives as several rows; fold them into one entry.
  const groups = new Map<string, WordGroup>()
  for (const row of rows) {
    const group = groups.get(row.word) ?? { outlines: [], lists: [], line: row.line ?? 0 }
    const known = new Set(group.outlines.map(formatOutline))
    for (const outline of row.outlines) {
      if (!known.has(formatOutline(outline))) group.outlines.push(outline)
    }
    if (row.list !== '' && !group.lists.includes(row.list)) group.lists.push(row.list)
    groups.set(row.word, group)
  }

  const existingWords = new Set(repo.listEntries().map((e) => e.word))
  const listIds = new Map(repo.listLists().map((l) => [l.name, l.id]))
  let added = 0
  let skipped = 0
  let listsCreated = 0

  for (const [word, group] of groups) {
    if (existingWords.has(word)) {
      skipped++
      continue
    }
    try {
      const ids = group.lists.map((name) => {
        let id = listIds.get(name)
        if (id === undefined) {
          id = repo.createList(name).id
          listIds.set(name, id)
          listsCreated++
        }
        return id
      })
      repo.addEntry(word, group.outlines, ids)
      added++
    } catch (error) {
      if (!(error instanceof LibraryError)) throw error
      errors.push({ line: group.line, message: error.message })
    }
  }

  return { added, skipped, listsCreated, errors: errors.sort((a, b) => a.line - b.line) }
}
