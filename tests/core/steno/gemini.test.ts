import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GeminiPrParser } from '@core/steno/gemini'

interface Fixture {
  name: string
  bytes: number[]
  strokes: string[]
}

const fixtures: Fixture[] = JSON.parse(
  readFileSync(new URL('../../fixtures/gemini/packets.json', import.meta.url), 'utf8')
)
const KAT = [128, 8, 32, 0, 4, 0]
const STAR = [128, 0, 8, 0, 0, 0]

describe('GeminiPrParser', () => {
  it.each(fixtures)('decodes fixture: $name', ({ bytes, strokes }) => {
    expect(new GeminiPrParser().push(Uint8Array.from(bytes))).toEqual(strokes)
  })

  it('decodes two packets delivered in one chunk', () => {
    const parser = new GeminiPrParser()
    expect(parser.push(Uint8Array.from([...KAT, ...STAR]))).toEqual(['KAT', '*'])
  })

  it('decodes one packet split across three chunks', () => {
    const parser = new GeminiPrParser()
    expect(parser.push(Uint8Array.from(KAT.slice(0, 2)))).toEqual([])
    expect(parser.push(Uint8Array.from(KAT.slice(2, 5)))).toEqual([])
    expect(parser.push(Uint8Array.from(KAT.slice(5)))).toEqual(['KAT'])
  })

  it('discards bytes that arrive before any start byte', () => {
    const parser = new GeminiPrParser()
    expect(parser.push(Uint8Array.from([5, 18, 99, ...KAT]))).toEqual(['KAT'])
  })

  it('drops a packet cut short by a new start byte and emits nothing for it', () => {
    const parser = new GeminiPrParser()
    expect(parser.push(Uint8Array.from([128, 8, ...KAT]))).toEqual(['KAT'])
  })

  it('ignores stray continuation bytes after a complete packet', () => {
    const parser = new GeminiPrParser()
    expect(parser.push(Uint8Array.from([...KAT, 12, 34]))).toEqual(['KAT'])
    expect(parser.push(Uint8Array.from(STAR))).toEqual(['*'])
  })

  it('forgets a partial packet on reset', () => {
    const parser = new GeminiPrParser()
    parser.push(Uint8Array.from(KAT.slice(0, 3)))
    parser.reset()
    expect(parser.push(Uint8Array.from(KAT.slice(3)))).toEqual([])
    expect(parser.push(Uint8Array.from(STAR))).toEqual(['*'])
  })
})
