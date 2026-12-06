import { describe, expect, it } from 'vitest'
import { accuracy, isTroublesome, perMinute, score } from '@core/quiz/stats'

describe('quiz stats', () => {
  it('scores correct words weighted by accuracy', () => {
    expect(score(40, 0)).toBe(40)
    expect(score(48, 12)).toBe(38.4)
    expect(score(0, 0)).toBe(0)
  })

  it('has zero accuracy when nothing was attempted', () => {
    expect(accuracy(0, 0)).toBe(0)
    expect(accuracy(3, 1)).toBe(0.75)
  })

  it('computes correct words per minute without dividing by zero', () => {
    expect(perMinute(30, 60000)).toBe(30)
    expect(perMinute(5, 0)).toBe(0)
  })

  it('flags words with 3+ attempts and accuracy under 70% as troublesome', () => {
    expect(isTroublesome({ attempts: 3, accuracy: 0.69 })).toBe(true)
    expect(isTroublesome({ attempts: 2, accuracy: 0 })).toBe(false)
    expect(isTroublesome({ attempts: 3, accuracy: 0.7 })).toBe(false)
  })
})
