import type { SrsState } from '../srs/scheduler'
import type { Outline } from '../steno/keys'

export interface Entry {
  id: number
  word: string
  /** The first outline is the preferred one. */
  outlines: Outline[]
  listIds: number[]
  srs: SrsState | null
}

export interface List {
  id: number
  name: string
}
