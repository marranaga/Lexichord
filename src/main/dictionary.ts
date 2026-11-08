import { parsePloverDict, searchDict, selectWords, type DictWord, type PloverDict } from '../core/io/plover'
import type { DictionaryAddSummary, DictionaryInfo } from '../shared/api'
import { LibraryError, type LibraryRepo } from './db/repo'

const MAX_SEARCH_RESULTS = 200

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

  constructor(private readonly repo: LibraryRepo) {}

  /** Replaces the loaded dictionary. A file that is not a dictionary leaves the previous one in place. */
  load(name: string, json: string): DictionaryInfo {
    const result = parsePloverDict(json)
    if (!result.ok) throw coded('invalid_dictionary', result.message)
    this.dict = result.dict
    return { name, words: result.dict.size, skipped: result.skipped }
  }

  search(query: string, limit: number): DictWord[] {
    const bounded = Math.min(Math.max(1, Math.floor(limit)), MAX_SEARCH_RESULTS)
    return searchDict(this.loaded(), query, bounded)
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
    return { added, existing, missing }
  }

  private loaded(): PloverDict {
    if (this.dict === null) throw coded('no_dictionary', 'Load a Plover dictionary first.')
    return this.dict
  }
}
