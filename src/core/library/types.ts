import type { SrsState } from '../srs/scheduler'
import type { Outline } from '../steno/keys'

export interface Entry {
  id: number
  word: string
  /** The first outline is the preferred one. */
  outlines: Outline[]
  listIds: number[]
  srs: SrsState | null
  /** A brief (shortened outline, possibly for a phrase) rather than a plain word. */
  isBrief: boolean
}

/** Which entries a quiz draws from. */
export type EntryKind = 'all' | 'words' | 'briefs'

export interface List {
  id: number
  name: string
}
