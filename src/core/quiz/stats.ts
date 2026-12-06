import type { EntryKind } from '../library/types'
import type { Mode } from './session'

export interface QuizRunInput {
  /** ISO 8601 time the quiz began. */
  startedAt: string
  mode: Mode
  /** The configured limit of a timed run, or null for runs without one. */
  durationSec: number | null
  listId: number | null
  kind: EntryKind
  wordsShown: number
  correct: number
  missed: number
  /** Active quiz time (paused time excluded). */
  elapsedMs: number
}

export interface QuizRun extends QuizRunInput {
  id: number
  score: number
  perMinute: number
}

export interface SavedQuizRun {
  run: QuizRun
  /** True when this run beat every earlier run of the same duration. */
  isBest: boolean
}

export interface WordStat {
  entryId: number
  word: string
  attempts: number
  correct: number
  accuracy: number
  lastTestedAt: string
}

const TROUBLE_MIN_ATTEMPTS = 3
const TROUBLE_BELOW_ACCURACY = 0.7

const round = (value: number, places: number): number => {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

/** Share of attempts answered correctly, 0..1; 0 when nothing was attempted. */
export function accuracy(correct: number, missed: number): number {
  const total = correct + missed
  return total === 0 ? 0 : correct / total
}

/** Correct words weighted by accuracy, to two decimals. */
export function score(correct: number, missed: number): number {
  return round(correct * accuracy(correct, missed), 2)
}

/** Correct words per minute to one decimal; 0 when no time has passed. */
export function perMinute(correct: number, elapsedMs: number): number {
  return elapsedMs <= 0 ? 0 : round(correct / (elapsedMs / 60000), 1)
}

/** A word tested often enough to judge and missed too much of the time. */
export function isTroublesome(stat: { attempts: number; accuracy: number }): boolean {
  return stat.attempts >= TROUBLE_MIN_ATTEMPTS && stat.accuracy < TROUBLE_BELOW_ACCURACY
}
