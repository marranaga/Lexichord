import type { Outline, Stroke } from '../steno/keys'
import { OutlineMatcher, type MatchResult } from '../steno/matcher'
import { perMinute, score } from './stats'

export interface Card {
  entryId: number
  word: string
  outlines: Outline[]
}

export interface Attempt {
  entryId: number
  correct: boolean
  revealed: boolean
  elapsedMs: number
}

export type Mode = 'smart' | 'sequential' | 'timed'

export interface SessionConfig {
  mode: Mode
  cards: Card[]
  /** Maximum number of distinct cards in the session. Ignored in timed mode, which uses the whole pool. */
  length: number
  shuffle: boolean
  timeLimitMs?: number
  rng?: () => number
}

/** A missed card in smart mode returns after this many other cards (or at the end). */
const REQUEUE_GAP = 3

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * One quiz run. A card's first wrong stroke records a miss; the card then stays
 * until it is answered correctly or revealed. A reveal counts as a miss.
 */
export class QuizSession {
  private queue: Card[]
  private matcher: OutlineMatcher | null = null
  private missed = false
  private readonly log: Attempt[] = []
  private readonly startedAt: number
  private pausedAt: number | null = null
  private pausedTotal = 0
  private cardStartedAt = 0
  private timedOut = false

  constructor(
    private readonly config: SessionConfig,
    private readonly now: () => number
  ) {
    const ordered = config.shuffle ? shuffled(config.cards, config.rng ?? Math.random) : config.cards
    this.queue =
      config.mode === 'timed' ? [...ordered] : ordered.slice(0, Math.max(0, config.length))
    this.startedAt = now()
    this.beginCard()
  }

  current(): Card | null {
    return this.isFinished() ? null : this.queue[0]
  }

  feed(stroke: Stroke): MatchResult | 'ignored' {
    if (this.isFinished() || this.pausedAt !== null || this.matcher === null) return 'ignored'
    const result = this.matcher.feed(stroke)
    if (result === 'wrong') this.recordMiss(false)
    if (result === 'correct') {
      if (!this.missed) this.record(true, false)
      this.advance()
    }
    return result
  }

  /** Shows the preferred outline and moves on. Counts as a miss unless one was already recorded. */
  reveal(): Outline {
    const card = this.current()
    if (card === null) throw new Error('No current card to reveal')
    this.recordMiss(true)
    this.advance()
    return card.outlines[0] ?? []
  }

  pause(): void {
    if (this.pausedAt === null) this.pausedAt = this.now()
  }

  resume(): void {
    if (this.pausedAt === null) return
    this.pausedTotal += this.now() - this.pausedAt
    this.pausedAt = null
  }

  isFinished(): boolean {
    if (this.config.mode === 'timed' && this.config.timeLimitMs !== undefined) {
      if (this.activeMs() >= this.config.timeLimitMs) this.timedOut = true
    }
    return this.timedOut || this.queue.length === 0
  }

  /** Milliseconds left in a timed drill, or null when the mode has no time limit. */
  timeLeftMs(): number | null {
    if (this.config.mode !== 'timed' || this.config.timeLimitMs === undefined) return null
    return Math.max(0, this.config.timeLimitMs - this.activeMs())
  }

  attempts(): readonly Attempt[] {
    return this.log
  }

  summary(): {
    total: number
    correct: number
    missed: number
    revealed: number
    /** Mean time to a correct answer in ms (paused time excluded), or null if none were correct. */
    averageCorrectMs: number | null
    /** Cards answered or missed; the same as `total`. */
    wordsShown: number
    /** Time spent in the session in ms, paused time excluded. */
    elapsedMs: number
    /** Correct words weighted by accuracy. */
    score: number
    /** Correct words per minute of active time. */
    perMinute: number
  } {
    const elapsedMs = this.activeMs()
    const right = this.log.filter((a) => a.correct)
    const elapsed = right.reduce((sum, a) => sum + a.elapsedMs, 0)
    const missed = this.log.length - right.length
    return {
      total: this.log.length,
      correct: right.length,
      missed,
      revealed: this.log.filter((a) => a.revealed).length,
      averageCorrectMs: right.length === 0 ? null : elapsed / right.length,
      wordsShown: this.log.length,
      elapsedMs,
      score: score(right.length, missed),
      perMinute: perMinute(right.length, elapsedMs)
    }
  }

  /** Time spent in the session, excluding paused time. */
  private activeMs(): number {
    const clock = this.pausedAt ?? this.now()
    return clock - this.startedAt - this.pausedTotal
  }

  /** A timed run never runs out of words: it deals the whole pool again, without repeating `last` first. */
  private refill(last: Card): void {
    const { cards, shuffle, rng } = this.config
    this.queue = shuffle ? shuffled(cards, rng ?? Math.random) : [...cards]
    if (this.queue.length > 1 && this.queue[0] === last) {
      ;[this.queue[0], this.queue[1]] = [this.queue[1], this.queue[0]]
    }
  }

  private beginCard(): void {
    const card = this.queue[0]
    this.matcher = card === undefined ? null : new OutlineMatcher(card.outlines)
    this.missed = false
    this.cardStartedAt = this.activeMs()
  }

  private record(correct: boolean, revealed: boolean): void {
    this.log.push({
      entryId: this.queue[0].entryId,
      correct,
      revealed,
      elapsedMs: this.activeMs() - this.cardStartedAt
    })
  }

  private recordMiss(revealed: boolean): void {
    if (this.missed) return
    this.missed = true
    this.record(false, revealed)
  }

  private advance(): void {
    const card = this.queue.shift()!
    const requeues = this.config.mode === 'smart' || this.config.mode === 'timed'
    if (this.config.mode === 'timed' && this.queue.length === 0) {
      // The new deal already holds this card, so a miss needs no re-queue here.
      this.refill(card)
    } else if (requeues && this.missed) {
      this.queue.splice(Math.min(REQUEUE_GAP, this.queue.length), 0, card)
    }
    this.beginCard()
  }
}
