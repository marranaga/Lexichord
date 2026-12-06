import { parsePloverDict, selectWords, type DictWord, type PloverDict } from '../core/io/plover'
import type { DictionaryAddSummary, DictionaryInfo, DictionaryPage } from '../shared/api'
import { LibraryError, type LibraryRepo } from './db/repo'

const MAX_PAGE_SIZE = 200

const byWord = (a: string, b: string): number => {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0
}

/** Error with a lower_snake code, which the IPC layer passes to the renderer as-is. */
function coded(code: 'invalid_dictionary' | 'no_dictionary', message: string): Error {
  return Object.assign(new Error(message), { code })
}

/**
 * Holds one loaded Plover dictionary in the main process (they run to hundreds of thousands of
 * entries, which the renderer should never have to hold) and turns chosen words into library entries.
 */
export class DictionaryService {
  private dict: PloverDict | null = null
  /** Every word, alphabetical, so a page is a slice. */
  private sorted: string[] = []

  constructor(private readonly repo: LibraryRepo) {}

  /** Replaces the loaded dictionary. A file that is not a dictionary leaves the previous one in place. */
  load(name: string, json: string): DictionaryInfo {
    const result = parsePloverDict(json)
    if (!result.ok) throw coded('invalid_dictionary', result.message)
    this.dict = result.dict
    this.sorted = [...result.dict.keys()].sort(byWord)
    return { name, words: result.dict.size, skipped: result.skipped }
  }

  /** One page of the words containing `query` (all words if it is blank), alphabetical, with the match count. */
  browse(query: string, offset: number, limit: number): DictionaryPage {
    const dict = this.loaded()
    const matches = this.matching(query)
    const size = Math.min(Math.max(1, Math.floor(limit)), MAX_PAGE_SIZE)
    const start = Math.max(0, Math.floor(offset))
    const words = matches
      .slice(start, start + size)
      .map((word) => ({ word, outlines: dict.get(word) as DictWord['outlines'] }))
    return { total: matches.length, words }
  }

  /** Adds every word `query` matches (every word if it is blank), as `addWords` would. */
  addMatching(query: string, listId: number | null): DictionaryAddSummary {
    this.loaded()
    return this.addWords(this.matching(query), listId)
  }

  /**
   * Adds the given words from the dictionary. Words already in the library keep their own outlines
   * but are still put in the chosen list, since that is what asking to add them to a list means.
   */
  addWords(words: string[], listId: number | null): DictionaryAddSummary {
    const dict = this.loaded()
    if (listId !== null && !this.repo.listLists().some((l) => l.id === listId)) {
      throw new LibraryError('not_found', 'No such list')
    }
    const { found, missing } = selectWords(dict, words)
    const existingByWord = new Map(this.repo.listEntries().map((e) => [e.word, e]))

    let added = 0
    let existing = 0
    this.repo.batch(() => {
      for (const { word, outlines } of found) {
        const entry = existingByWord.get(word)
        if (entry) {
          existing++
          if (listId !== null && !entry.listIds.includes(listId)) {
            this.repo.setMembership(entry.id, [...entry.listIds, listId])
          }
        } else {
          this.repo.addEntry(word, outlines, listId === null ? [] : [listId])
          added++
        }
      }
    })
    return { added, existing, missing }
  }

  private matching(query: string): string[] {
    const needle = query.trim().toLowerCase()
    return needle === '' ? this.sorted : this.sorted.filter((w) => w.toLowerCase().includes(needle))
  }

  private loaded(): PloverDict {
    if (this.dict === null) throw coded('no_dictionary', 'Load a Plover dictionary first.')
    return this.dict
  }
}
