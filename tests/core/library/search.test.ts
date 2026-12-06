import { describe, expect, it } from 'vitest'
import { matchesQuery } from '@core/library/search'

const find = (query: string, words: string[]) => words.filter((w) => matchesQuery(w, query))

describe('matchesQuery', () => {
  const words = ['cat', 'cats', 'scat', 'catalog', 'dog', 'Cat', 'as soon as possible', 'a.b']

  it('matches everything for a blank query', () => {
    expect(find('', words)).toEqual(words)
    expect(find('   ', words)).toEqual(words)
  })

  it('matches words containing the text, ignoring case, when there is no wildcard', () => {
    expect(find('cat', words)).toEqual(['cat', 'cats', 'scat', 'catalog', 'Cat'])
    expect(find('  CAT ', words)).toEqual(['cat', 'cats', 'scat', 'catalog', 'Cat'])
  })

  it('treats * as "anything", anchoring the rest of the pattern to the whole word', () => {
    expect(find('ca*', words)).toEqual(['cat', 'cats', 'catalog', 'Cat'])
    expect(find('*at', words)).toEqual(['cat', 'scat', 'Cat'])
    expect(find('c*t', words)).toEqual(['cat', 'Cat'])
    expect(find('*cat*', words)).toEqual(['cat', 'cats', 'scat', 'catalog', 'Cat'])
    expect(find('cat*', words)).toEqual(['cat', 'cats', 'catalog', 'Cat'])
  })

  it('lets * match nothing and searches phrases', () => {
    expect(find('cat*', ['cat'])).toEqual(['cat'])
    expect(find('as soon*', words)).toEqual(['as soon as possible'])
    expect(find('*possible', words)).toEqual(['as soon as possible'])
  })

  it('treats every other character literally, including regex characters', () => {
    expect(find('a.b', words)).toEqual(['a.b'])
    expect(find('a*b', ['a.b', 'axb', 'ab'])).toEqual(['a.b', 'axb', 'ab'])
    expect(find('(cat', words)).toEqual([])
    expect(find('[', ['[x]', 'x'])).toEqual(['[x]'])
  })

  it('does not match a lone * against nothing in particular', () => {
    expect(find('*', words)).toEqual(words)
  })
})
