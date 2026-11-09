import { describe, expect, it } from 'vitest'
import { exportCsv, parseCsv, type CsvRow } from '@core/io/csv'

const row = (word: string, outlines: string[][], list = ''): CsvRow => ({ word, outlines, list })

describe('exportCsv', () => {
  it('writes a header and joins a word’s outlines with |', () => {
    const csv = exportCsv([row('cat', [['KAT'], ['KA', 'T']], 'Briefs')])
    expect(csv.replace(/^﻿/, '').split('\n')).toEqual([
      'word,outlines,list,brief',
      'cat,KAT|KA/T,Briefs,',
      ''
    ])
  })

  it('marks briefs in the brief column', () => {
    const csv = exportCsv([{ ...row('as soon as possible', [['A', 'SPA']]), brief: true }])
    expect(csv.replace(/^﻿/, '').split('\n')[1]).toBe('as soon as possible,A/SPA,,yes')
  })

  it('starts with a byte-order mark so spreadsheets read non-ASCII words correctly', () => {
    expect(exportCsv([]).startsWith('﻿')).toBe(true)
  })
})

describe('parseCsv: briefs', () => {
  it('reads the optional brief column and treats a missing column or blank as a plain word', () => {
    const { rows } = parseCsv('word,outlines,list,brief\ncat,KAT,,\nasap,A/SPA,,yes\nbtw,PW/TW,,TRUE\n')
    expect(rows.map((r) => [r.word, r.brief])).toEqual([
      ['cat', false],
      ['asap', true],
      ['btw', true]
    ])
    expect(parseCsv('word,outlines,list\ncat,KAT,\n').rows[0].brief).toBe(false)
  })

  it('keeps a row a brief when any row for the same word and list says so', () => {
    const { rows } = parseCsv('word,outlines,list,brief\nasap,A/SPA,L,\nasap,A/SPA,L,yes\n')
    expect(rows).toHaveLength(1)
    expect(rows[0].brief).toBe(true)
  })

  it('round-trips a brief phrase', () => {
    const { rows } = parseCsv(
      exportCsv([{ ...row('as soon as possible', [['A', 'SPA']], 'Briefs'), brief: true }])
    )
    expect(rows[0]).toMatchObject({ word: 'as soon as possible', list: 'Briefs', brief: true })
  })
})

describe('parseCsv', () => {
  it('round-trips awkward words, outlines, and list names without loss', () => {
    const rows = [
      row('a,b', [['KAT']], 'List, with comma'),
      row('say "hi"', [['SAEU'], ['SAEU', 'HAOEU']], 'Quotes "here"'),
      row('two\nlines', [['TWO']], 'Multi\nline'),
      row('café', [['KAFPBLG']], ''),
      row('日本語', [['TKPW']], 'Unicode'),
      row("it's", [['EUT', 'S']], ''),
      row('-ing', [['-G']], 'Suffixes'),
      row('1st', [['1', 'STKPWHR']], '')
    ]
    const { rows: parsed, errors } = parseCsv(exportCsv(rows))
    expect(errors).toEqual([])
    expect(parsed.map(({ word, outlines, list }) => ({ word, outlines, list }))).toEqual(rows)
  })

  it('strips a leading byte-order mark', () => {
    const { rows } = parseCsv('﻿word,outlines,list\ncat,KAT,\n')
    expect(rows).toMatchObject([{ word: 'cat', outlines: [['KAT']] }])
  })

  it('reads CRLF line endings', () => {
    const { rows, errors } = parseCsv('word,outlines,list\r\ncat,KAT,A\r\ndog,TKOG,B\r\n')
    expect(errors).toEqual([])
    expect(rows.map((r) => r.word)).toEqual(['cat', 'dog'])
  })

  it('reports a bad outline with its line number and still reads the other rows', () => {
    const { rows, errors } = parseCsv('word,outlines,list\ncat,KAT,\ndog,kat,\nsun,SUPB,\n')
    expect(rows.map((r) => r.word)).toEqual(['cat', 'sun'])
    expect(errors).toEqual([{ line: 3, message: expect.stringContaining('"kat"') }])
  })

  it('counts lines correctly across quoted multi-line cells and blank lines', () => {
    const text = 'word,outlines,list\n"multi\nline",KA,\n\nbad,kat,\n'
    const { rows, errors } = parseCsv(text)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ word: 'multi\nline', line: 2 })
    expect(errors).toEqual([{ line: 5, message: expect.any(String) }])
  })

  it('merges repeated words in the same list, keeping outline order and dropping repeats', () => {
    const { rows } = parseCsv('word,outlines,list\ncat,KAT,A\ncat,KA/T|KAT,A\n')
    expect(rows).toMatchObject([{ word: 'cat', list: 'A', outlines: [['KAT'], ['KA', 'T']], line: 2 }])
  })

  it('keeps the same word in different lists as separate rows', () => {
    const { rows } = parseCsv('word,outlines,list\ncat,KAT,A\ncat,KAT,B\n')
    expect(rows.map((r) => r.list)).toEqual(['A', 'B'])
  })

  it('normalizes outlines the way Plover writes them', () => {
    const { rows } = parseCsv('word,outlines,list\ntees,TS,\n')
    expect(rows[0].outlines).toEqual([['T-S']])
  })

  it('finds columns by name in any order, ignoring case, spacing, and extra columns', () => {
    const { rows, errors } = parseCsv(' Notes , LIST ,Outlines,WORD\nx,Briefs,KAT,cat\n')
    expect(errors).toEqual([])
    expect(rows).toMatchObject([{ word: 'cat', outlines: [['KAT']], list: 'Briefs' }])
  })

  it('treats the list column as optional', () => {
    const { rows, errors } = parseCsv('word,outlines\ncat,KAT\n')
    expect(errors).toEqual([])
    expect(rows[0].list).toBe('')
  })

  it('reports a missing header once instead of guessing', () => {
    const { rows, errors } = parseCsv('cat,KAT,\ndog,TKOG,\n')
    expect(rows).toEqual([])
    expect(errors).toEqual([{ line: 1, message: expect.stringContaining('"word"') }])
  })

  it('reads an empty file as no rows and no errors', () => {
    expect(parseCsv('')).toEqual({ rows: [], errors: [] })
    expect(parseCsv('\n\n')).toEqual({ rows: [], errors: [] })
    expect(parseCsv('﻿')).toEqual({ rows: [], errors: [] })
  })

  it('skips blank lines and tolerates a missing trailing newline', () => {
    const { rows } = parseCsv('word,outlines,list\n\ncat,KAT,\n\ndog,TKOG,')
    expect(rows.map((r) => r.word)).toEqual(['cat', 'dog'])
  })

  it('reports a missing word or missing outlines', () => {
    const { rows, errors } = parseCsv('word,outlines,list\n,KAT,\ncat,,\n  ,  ,\nok,KAT,\n')
    expect(rows.map((r) => r.word)).toEqual(['ok'])
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4])
  })

  it('does not throw on an unterminated quote and points at the line', () => {
    const { rows, errors } = parseCsv('word,outlines,list\ncat,KAT,\n"dog,TKOG,\n')
    expect(rows).toEqual([])
    expect(errors).toEqual([{ line: 3, message: expect.stringContaining('CSV') }])
  })

  it('tolerates rows with fewer columns than the header', () => {
    const { rows, errors } = parseCsv('word,outlines,list\ncat,KAT\n')
    expect(errors).toEqual([])
    expect(rows).toMatchObject([{ word: 'cat', list: '' }])
  })
})
