import type { LexichordApi } from '../shared/api'

declare global {
  interface Window {
    lexichord: LexichordApi
  }
}
