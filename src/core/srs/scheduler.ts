export interface SrsState {
  ease: number
  intervalDays: number
  reps: number
  /** ISO 8601 timestamp when the card is next due. */
  dueAt: string
}

export const NEW_STATE: Omit<SrsState, 'dueAt'> = { ease: 2.5, intervalDays: 0, reps: 0 }

const MIN_EASE = 1.3
const EASE_PENALTY = 0.2
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * SM-2-style scheduling with two grades: correct or missed (a reveal counts as missed).
 * A correct answer to a card that is not due yet changes nothing: practising early (or retrying
 * right after a miss) is not evidence of remembering over the gap, so it must not stretch the interval.
 */
export function schedule(prev: SrsState | null, correct: boolean, now: Date): SrsState {
  if (correct && prev !== null && !isDue(prev, now)) return prev
  const { ease, intervalDays, reps } = prev ?? NEW_STATE
  let next: Omit<SrsState, 'dueAt'>
  if (correct) {
    const nextReps = reps + 1
    const nextInterval =
      nextReps === 1 ? 1 : nextReps === 2 ? 6 : Math.round(intervalDays * ease)
    next = { ease, intervalDays: nextInterval, reps: nextReps }
  } else {
    // Rounded to cents so repeated misses don't drift (2.5 - 0.2 - 0.2 is not exactly 2.1).
    const lowered = Math.round((ease - EASE_PENALTY) * 100) / 100
    next = { ease: Math.max(MIN_EASE, lowered), intervalDays: 1, reps: 0 }
  }
  return { ...next, dueAt: new Date(now.getTime() + next.intervalDays * DAY_MS).toISOString() }
}

/** A card with no review state has never been seen, so it is due. */
export function isDue(state: SrsState | null, now: Date): boolean {
  return state === null || new Date(state.dueAt).getTime() <= now.getTime()
}
