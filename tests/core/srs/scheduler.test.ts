import { describe, expect, it } from 'vitest'
import { isDue, NEW_STATE, schedule, type SrsState } from '@core/srs/scheduler'

const now = new Date('2026-01-01T00:00:00.000Z')
const state = (ease: number, intervalDays: number, reps: number): SrsState => ({
  ease,
  intervalDays,
  reps,
  dueAt: '2025-12-31T00:00:00.000Z'
})

describe('schedule: correct answers', () => {
  it('treats a new card as ease 2.5 and gives 1 day after the first correct answer', () => {
    expect(schedule(null, true, now)).toEqual({
      ease: 2.5,
      intervalDays: 1,
      reps: 1,
      dueAt: '2026-01-02T00:00:00.000Z'
    })
  })

  it('gives 6 days after the second correct answer in a row', () => {
    expect(schedule(state(2.5, 1, 1), true, now)).toEqual({
      ease: 2.5,
      intervalDays: 6,
      reps: 2,
      dueAt: '2026-01-07T00:00:00.000Z'
    })
  })

  it('multiplies the interval by the ease from the third correct answer on', () => {
    expect(schedule(state(2.5, 6, 2), true, now).intervalDays).toBe(15)
    expect(schedule(state(2.5, 15, 3), true, now).intervalDays).toBe(38)
  })

  it('leaves the ease unchanged on a correct answer', () => {
    expect(schedule(state(2.1, 6, 2), true, now).ease).toBe(2.1)
  })
})

describe('schedule: misses', () => {
  it('resets reps, schedules for tomorrow, and lowers the ease by 0.2', () => {
    expect(schedule(state(2.5, 15, 3), false, now)).toEqual({
      ease: 2.3,
      intervalDays: 1,
      reps: 0,
      dueAt: '2026-01-02T00:00:00.000Z'
    })
  })

  it('treats a missed new card like any other miss', () => {
    expect(schedule(null, false, now)).toMatchObject({ ease: 2.3, intervalDays: 1, reps: 0 })
  })

  it('never lets the ease fall below 1.3', () => {
    let s: SrsState | null = state(1.5, 6, 2)
    for (let i = 0; i < 5; i++) s = schedule(s, false, now)
    expect(s.ease).toBe(1.3)
  })

  it('does not accumulate floating-point error in the ease', () => {
    let s: SrsState | null = null
    for (let i = 0; i < 3; i++) s = schedule(s, false, now)
    expect(s?.ease).toBe(1.9)
  })
})

describe('isDue', () => {
  it('treats a card with no review state as due', () => {
    expect(isDue(null, now)).toBe(true)
  })

  it('is due when dueAt is in the past or exactly now', () => {
    expect(isDue({ ...NEW_STATE, dueAt: '2025-12-31T00:00:00.000Z' }, now)).toBe(true)
    expect(isDue({ ...NEW_STATE, dueAt: now.toISOString() }, now)).toBe(true)
  })

  it('is not due when dueAt is in the future', () => {
    expect(isDue({ ...NEW_STATE, dueAt: '2026-01-02T00:00:00.000Z' }, now)).toBe(false)
  })
})
