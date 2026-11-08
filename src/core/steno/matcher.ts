import type { Outline, Stroke } from './keys'

export type MatchResult = 'correct' | 'partial' | 'wrong'

/** Checks a stream of strokes against any one of several accepted outlines. */
export class OutlineMatcher {
  private buffer: Stroke[] = []

  constructor(private readonly accepted: readonly Outline[]) {}

  feed(stroke: Stroke): MatchResult {
    this.buffer.push(stroke)
    const isPrefixOf = (outline: Outline): boolean =>
      this.buffer.every((s, i) => outline[i] === s)

    if (this.accepted.some((o) => o.length === this.buffer.length && isPrefixOf(o))) {
      this.reset()
      return 'correct'
    }
    if (this.accepted.some((o) => o.length > this.buffer.length && isPrefixOf(o))) {
      return 'partial'
    }
    this.reset()
    return 'wrong'
  }

  reset(): void {
    this.buffer = []
  }
}
