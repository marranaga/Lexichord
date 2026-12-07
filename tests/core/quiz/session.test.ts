import { describe, expect, it } from 'vitest'
import { QuizSession, type Card, type SessionConfig } from '@core/quiz/session'

const card = (entryId: number, word: string, ...outlines: string[][]): Card => ({
  entryId,
  word,
  outlines
})
const A = card(1, 'cat', ['KAT'], ['KA', 'T'])
const B = card(2, 'dog', ['TKOG'])
const C = card(3, 'sun', ['SUPB'])
const D = card(4, 'moon', ['PHAOPB'])
const E = card(5, 'star', ['STAR'])

function setup(cfg: Partial<SessionConfig> & Pick<SessionConfig, 'cards'>) {
  const clock = { t: 0 }
  const session = new QuizSession(
    { mode: 'smart', length: 100, shuffle: false, ...cfg },
    () => clock.t
  )
  return { session, clock }
}

/** Answers every remaining card correctly and returns the words in the order they appeared. */
function drain(session: QuizSession): string[] {
  const seen: string[] = []
  for (let c = session.current(); c !== null; c = session.current()) {
    seen.push(c.word)
    session.feed(c.outlines[0][0])
    if (c.outlines[0].length > 1) session.feed(c.outlines[0][1])
  }
  return seen
}

describe('QuizSession: answering', () => {
  it('records one correct attempt with the elapsed time for a first-try answer', () => {
    const { session, clock } = setup({ cards: [A, B] })
    expect(session.current()).toBe(A)
    clock.t = 800
    expect(session.feed('KAT')).toBe('correct')
    expect(session.attempts()).toEqual([
      { entryId: 1, correct: true, revealed: false, elapsedMs: 800 }
    ])
    expect(session.current()).toBe(B)
  })

  it('accepts any listed outline and reports partial for the first stroke of a longer one', () => {
    const { session } = setup({ cards: [A] })
    expect(session.feed('KA')).toBe('partial')
    expect(session.feed('T')).toBe('correct')
  })

  it('records a miss at the first wrong stroke and keeps the card until it is answered', () => {
    const { session, clock } = setup({ cards: [A, B] })
    clock.t = 300
    expect(session.feed('TKOG')).toBe('wrong')
    expect(session.attempts()).toEqual([
      { entryId: 1, correct: false, revealed: false, elapsedMs: 300 }
    ])
    expect(session.current()).toBe(A)
    expect(session.feed('TKOG')).toBe('wrong')
    expect(session.attempts()).toHaveLength(1)
    expect(session.feed('KAT')).toBe('correct')
    expect(session.attempts()).toHaveLength(1)
    expect(session.current()).toBe(B)
  })

  it('summarizes the session', () => {
    const { session } = setup({ cards: [A, B, C], mode: 'sequential' })
    session.feed('KAT') // cat: correct
    session.reveal() // dog: revealed
    session.feed('KAT') // sun: wrong
    expect(session.summary()).toMatchObject({
      total: 3,
      correct: 1,
      missed: 2,
      revealed: 1,
      averageCorrectMs: 0
    })
  })

  it('reports the average time of the correct answers only, and null when there are none', () => {
    const { session, clock } = setup({ cards: [A, B, C], mode: 'sequential' })
    expect(session.summary().averageCorrectMs).toBeNull()
    clock.t = 1000
    session.feed('KAT') // correct after 1000 ms
    clock.t = 1500
    session.feed('KAT') // wrong on dog at 500 ms into that card: a miss, not counted
    clock.t = 4000
    session.feed('TKOG') // dog finally correct (no new attempt: the miss was recorded)
    clock.t = 7000
    session.feed('SUPB') // sun correct after 3000 ms
    expect(session.summary().averageCorrectMs).toBe(2000)
  })
})

describe('QuizSession: reveal', () => {
  it('returns the preferred outline, counts as a miss, and moves on', () => {
    const { session } = setup({ cards: [A, B] })
    expect(session.reveal()).toEqual(['KAT'])
    expect(session.attempts()).toEqual([
      { entryId: 1, correct: false, revealed: true, elapsedMs: 0 }
    ])
    expect(session.current()).toBe(B)
  })

  it('adds no second attempt when the card was already missed', () => {
    const { session } = setup({ cards: [A, B] })
    session.feed('TKOG')
    session.reveal()
    expect(session.attempts()).toHaveLength(1)
    expect(session.current()).toBe(B)
  })

  it('throws when there is no current card', () => {
    const { session } = setup({ cards: [] })
    expect(() => session.reveal()).toThrow()
  })
})

describe('QuizSession: modes', () => {
  it('smart mode brings a missed card back after three others and counts the retry', () => {
    const { session } = setup({ cards: [A, B, C, D, E], mode: 'smart' })
    session.feed('TKOG') // miss A
    session.feed('KAT') // A answered; advances and re-queues it
    expect(drain(session)).toEqual(['dog', 'sun', 'moon', 'cat', 'star'])
    expect(session.attempts().filter((a) => a.entryId === 1)).toEqual([
      expect.objectContaining({ correct: false }),
      expect.objectContaining({ correct: true })
    ])
  })

  it('smart mode puts a missed card at the end when fewer than three cards remain', () => {
    const { session } = setup({ cards: [A, B], mode: 'smart' })
    session.reveal()
    expect(drain(session)).toEqual(['dog', 'cat'])
  })

  it('smart mode re-queues a revealed card', () => {
    const { session } = setup({ cards: [A, B, C, D, E], mode: 'smart' })
    session.reveal()
    expect(drain(session)).toEqual(['dog', 'sun', 'moon', 'cat', 'star'])
  })

  it('sequential mode never repeats a missed card', () => {
    const { session } = setup({ cards: [A, B, C], mode: 'sequential' })
    session.feed('TKOG')
    session.feed('KAT')
    expect(drain(session)).toEqual(['dog', 'sun'])
    expect(session.isFinished()).toBe(true)
  })

  it('timed mode finishes at the limit and ignores later strokes', () => {
    const { session, clock } = setup({ cards: [A, B, C], mode: 'timed', timeLimitMs: 5000 })
    clock.t = 4999
    expect(session.feed('KAT')).toBe('correct')
    clock.t = 5000
    expect(session.isFinished()).toBe(true)
    expect(session.current()).toBeNull()
    expect(session.feed('TKOG')).toBe('ignored')
    expect(session.attempts()).toHaveLength(1)
  })

  it('timed mode keeps cycling past the pool size until the limit', () => {
    const { session, clock } = setup({ cards: [A, B], mode: 'timed', timeLimitMs: 60000 })
    const seen: string[] = []
    for (let i = 0; i < 5; i++) {
      const c = session.current()!
      seen.push(c.word)
      session.feed(c.outlines[0][0])
    }
    expect(seen).toEqual(['cat', 'dog', 'cat', 'dog', 'cat'])
    expect(session.isFinished()).toBe(false)
    clock.t = 60000
    expect(session.isFinished()).toBe(true)
  })

  it('timed mode never shows the same card twice in a row when the pool has two or more cards', () => {
    const values = [0.99, 0]
    const rng = (): number => values.shift() ?? 0
    const { session } = setup({
      cards: [A, B],
      mode: 'timed',
      timeLimitMs: 60000,
      shuffle: true,
      rng
    })
    const seen: string[] = []
    for (let i = 0; i < 6; i++) {
      const c = session.current()!
      seen.push(c.word)
      session.feed(c.outlines[0][0])
    }
    seen.slice(1).forEach((w, i) => expect(w).not.toBe(seen[i]))
  })

  it('timed mode brings a missed card back after three others', () => {
    const { session } = setup({ cards: [A, B, C, D, E], mode: 'timed', timeLimitMs: 60000 })
    session.feed('TKOG') // miss A
    session.feed('KAT')
    const seen: string[] = []
    for (let i = 0; i < 5; i++) {
      const c = session.current()!
      seen.push(c.word)
      session.feed(c.outlines[0][0])
    }
    expect(seen).toEqual(['dog', 'sun', 'moon', 'cat', 'star'])
  })

  it('timed mode does not repeat at once a card missed at the end of a cycle', () => {
    const { session } = setup({ cards: [A, B], mode: 'timed', timeLimitMs: 60000 })
    session.feed('KAT') // cat correct; dog is the last card of the cycle
    session.feed('KAT') // wrong for dog
    session.feed('TKOG')
    expect(session.current()).toBe(A)
  })

  it('timed mode with a single card keeps presenting it', () => {
    const { session } = setup({ cards: [A], mode: 'timed', timeLimitMs: 60000 })
    for (let i = 0; i < 3; i++) {
      expect(session.current()).toBe(A)
      session.feed('KAT')
    }
    expect(session.isFinished()).toBe(false)
  })

  it('timed mode ignores config.length', () => {
    const { session } = setup({ cards: [A, B, C], mode: 'timed', timeLimitMs: 60000, length: 1 })
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      const c = session.current()!
      seen.push(c.word)
      session.feed(c.outlines[0][0])
    }
    expect(seen).toEqual(['cat', 'dog', 'sun'])
  })

  it('timed mode with no cards is finished immediately', () => {
    const { session } = setup({ cards: [], mode: 'timed', timeLimitMs: 60000 })
    expect(session.isFinished()).toBe(true)
    expect(session.current()).toBeNull()
  })
})

describe('QuizSession: summary scoring', () => {
  it('reports score, wordsShown, elapsedMs and perMinute', () => {
    const { session, clock } = setup({ cards: [A, B, C, D], mode: 'timed', timeLimitMs: 60000 })
    session.feed('KAT')
    session.feed('TKOG')
    session.feed('SUPB')
    session.feed('KAT') // wrong for moon: miss
    clock.t = 30000
    const s = session.summary()
    expect(s).toMatchObject({
      wordsShown: 4,
      total: 4,
      correct: 3,
      missed: 1,
      elapsedMs: 30000,
      score: 2.25,
      perMinute: 6
    })
  })

  it('excludes paused time from elapsedMs', () => {
    const { session, clock } = setup({ cards: [A, B], mode: 'timed', timeLimitMs: 60000 })
    clock.t = 10000
    session.pause()
    clock.t = 50000
    session.resume()
    clock.t = 60000
    expect(session.summary().elapsedMs).toBe(20000)
  })
})

describe('QuizSession: pause and resume', () => {
  it('ignores strokes while paused and excludes paused time from elapsed time', () => {
    const { session, clock } = setup({ cards: [A, B] })
    clock.t = 1000
    session.pause()
    clock.t = 9000
    expect(session.feed('KAT')).toBe('ignored')
    session.resume()
    clock.t = 9500
    session.feed('KAT')
    expect(session.attempts()[0].elapsedMs).toBe(1500)
  })

  it('does not spend the timed-mode limit while paused', () => {
    const { session, clock } = setup({ cards: [A, B], mode: 'timed', timeLimitMs: 2000 })
    clock.t = 1000
    session.pause()
    clock.t = 60000
    expect(session.isFinished()).toBe(false)
    session.resume()
    clock.t = 60999
    expect(session.isFinished()).toBe(false)
    clock.t = 61000
    expect(session.isFinished()).toBe(true)
  })

  it('keeps the same card across a pause so a reconnect resumes where it left off', () => {
    const { session } = setup({ cards: [A, B] })
    session.pause()
    session.resume()
    expect(session.current()).toBe(A)
    expect(session.attempts()).toHaveLength(0)
  })

  it('treats a double pause or a stray resume as harmless', () => {
    const { session, clock } = setup({ cards: [A] })
    session.resume()
    clock.t = 100
    session.pause()
    clock.t = 200
    session.pause()
    clock.t = 400
    session.resume()
    expect(session.feed('KAT')).toBe('correct')
    expect(session.attempts()[0].elapsedMs).toBe(100)
  })
})

describe('QuizSession: time left', () => {
  it('counts down the timed-mode limit, never below zero', () => {
    const { session, clock } = setup({ cards: [A, B], mode: 'timed', timeLimitMs: 5000 })
    expect(session.timeLeftMs()).toBe(5000)
    clock.t = 1200
    expect(session.timeLeftMs()).toBe(3800)
    clock.t = 9000
    expect(session.timeLeftMs()).toBe(0)
  })

  it('does not count paused time', () => {
    const { session, clock } = setup({ cards: [A, B], mode: 'timed', timeLimitMs: 5000 })
    clock.t = 1000
    session.pause()
    clock.t = 4000
    expect(session.timeLeftMs()).toBe(4000)
  })

  it('is null when the mode has no time limit', () => {
    expect(setup({ cards: [A], mode: 'smart' }).session.timeLeftMs()).toBeNull()
    expect(setup({ cards: [A], mode: 'sequential', timeLimitMs: 5000 }).session.timeLeftMs()).toBeNull()
  })
})

describe('QuizSession: setup', () => {
  it('is finished immediately with no cards', () => {
    const { session } = setup({ cards: [] })
    expect(session.isFinished()).toBe(true)
    expect(session.current()).toBeNull()
    expect(session.feed('KAT')).toBe('ignored')
  })

  it('caps the session at the requested length', () => {
    const { session } = setup({ cards: [A, B, C, D], length: 2, mode: 'sequential' })
    expect(drain(session)).toEqual(['cat', 'dog'])
  })

  it('shuffles deterministically for a given rng and leaves order alone otherwise', () => {
    const makeRng = () => {
      let s = 7
      return () => ((s = (s * 48271) % 2147483647) / 2147483647)
    }
    const shuffled = () =>
      drain(
        setup({ cards: [A, B, C, D, E], shuffle: true, rng: makeRng(), mode: 'sequential' })
          .session
      )
    expect(shuffled()).toEqual(shuffled())
    expect([...shuffled()].sort()).toEqual(['cat', 'dog', 'moon', 'star', 'sun'])
    expect(shuffled()).not.toEqual(['cat', 'dog', 'sun', 'moon', 'star'])
    expect(drain(setup({ cards: [A, B, C], mode: 'sequential' }).session)).toEqual([
      'cat',
      'dog',
      'sun'
    ])
  })

  it('ignores strokes after the session ends', () => {
    const { session } = setup({ cards: [B], mode: 'sequential' })
    session.feed('TKOG')
    expect(session.feed('TKOG')).toBe('ignored')
  })
})
