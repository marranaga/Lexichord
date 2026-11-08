import { describe, expect, it } from 'vitest'
import { OutlineMatcher } from '@core/steno/matcher'

describe('OutlineMatcher', () => {
  it('accepts a single-stroke outline', () => {
    const matcher = new OutlineMatcher([['KAT']])
    expect(matcher.feed('KAT')).toBe('correct')
  })

  it('reports partial until a multi-stroke outline completes', () => {
    const matcher = new OutlineMatcher([['KAT'], ['KA', 'T']])
    expect(matcher.feed('KA')).toBe('partial')
    expect(matcher.feed('T')).toBe('correct')
  })

  it('accepts any listed outline, including the single-stroke alternative', () => {
    const matcher = new OutlineMatcher([['KAT'], ['KA', 'T']])
    expect(matcher.feed('KAT')).toBe('correct')
  })

  it('says wrong for a stroke that starts no accepted outline', () => {
    const matcher = new OutlineMatcher([['KAT']])
    expect(matcher.feed('TKOG')).toBe('wrong')
  })

  it('resets after a wrong stroke so a correct sequence still works', () => {
    const matcher = new OutlineMatcher([['KA', 'T']])
    expect(matcher.feed('TKOG')).toBe('wrong')
    expect(matcher.feed('KA')).toBe('partial')
    expect(matcher.feed('T')).toBe('correct')
  })

  it('says wrong when a correct prefix is followed by a wrong stroke', () => {
    const matcher = new OutlineMatcher([['KA', 'T']])
    expect(matcher.feed('KA')).toBe('partial')
    expect(matcher.feed('TKOG')).toBe('wrong')
    expect(matcher.feed('KA')).toBe('partial')
  })

  it('resets after a correct answer', () => {
    const matcher = new OutlineMatcher([['KA', 'T']])
    matcher.feed('KA')
    expect(matcher.feed('T')).toBe('correct')
    expect(matcher.feed('T')).toBe('wrong')
  })

  it('forgets a partial sequence on reset', () => {
    const matcher = new OutlineMatcher([['KA', 'T']])
    matcher.feed('KA')
    matcher.reset()
    expect(matcher.feed('T')).toBe('wrong')
  })

  it('always says wrong when nothing is accepted', () => {
    const matcher = new OutlineMatcher([])
    expect(matcher.feed('KAT')).toBe('wrong')
  })
})
