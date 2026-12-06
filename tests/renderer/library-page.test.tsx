// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../../src/renderer/src/components/Library'
import { installApi, type TestApi } from './helpers'

let t: TestApi
afterEach(() => {
  cleanup()
  t.close()
  vi.restoreAllMocks()
})

function setup() {
  t = installApi()
  return userEvent.setup()
}

const shownWords = () =>
  screen.queryByRole('list', { name: 'Entries' })
    ? within(screen.getByRole('list', { name: 'Entries' }))
        .getAllByRole('listitem')
        .filter((li) => li.querySelector('.word'))
        .map((li) => li.querySelector('.word')?.textContent)
    : []

describe('the add and edit pages', () => {
  it('has an "Add an entry" button that opens a separate page, leaving the library out of view', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    expect(screen.queryByLabelText('Word')).not.toBeInTheDocument() // no form on the library page
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))

    expect(screen.getByRole('heading', { name: 'Add an entry' })).toBeInTheDocument()
    expect(screen.getByLabelText('Word')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Entries' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Import CSV' })).not.toBeInTheDocument()
  })

  it('returns to the library on Cancel without saving', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Add an entry' })).toBeInTheDocument()
    expect(t.repo.listEntries()).toEqual([])
  })

  it('returns to the library with the new entry after saving', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.type(screen.getByRole('textbox', { name: 'Outline 1' }), 'KAT')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(await screen.findByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Word')).not.toBeInTheDocument()
  })

  it('opens editing as its own page too, pre-filled', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Edit cat' }))
    expect(screen.getByRole('heading', { name: 'Edit “cat”' })).toBeInTheDocument()
    expect(screen.getByLabelText('Word')).toHaveValue('cat')
    expect(screen.queryByRole('list', { name: 'Entries' })).not.toBeInTheDocument()
  })
})

describe('the outline fields', () => {
  it('starts with one blank outline and a plus button that adds another', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    expect(screen.getAllByRole('textbox', { name: /^Outline \d+$/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /Remove outline/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add another outline' }))
    expect(screen.getAllByRole('textbox', { name: /^Outline \d+$/ })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Remove outline 2' })).toBeInTheDocument()
  })

  it('marks the first outline preferred until another is ticked, one at a time', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.click(screen.getByRole('button', { name: 'Add another outline' }))
    const first = screen.getByRole('checkbox', { name: 'Outline 1 is preferred' })
    const second = screen.getByRole('checkbox', { name: 'Outline 2 is preferred' })
    expect(first).toBeChecked()
    expect(second).not.toBeChecked()
    await user.click(second)
    expect(first).not.toBeChecked()
    expect(second).toBeChecked()
  })

  it('saves the ticked outline first, ignoring blank rows', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.type(screen.getByRole('textbox', { name: 'Outline 1' }), 'KAT')
    await user.click(screen.getByRole('button', { name: 'Add another outline' }))
    await user.type(screen.getByRole('textbox', { name: 'Outline 2' }), 'KA/T')
    await user.click(screen.getByRole('button', { name: 'Add another outline' })) // left blank
    await user.click(screen.getByRole('checkbox', { name: 'Outline 2 is preferred' }))
    await user.click(screen.getByRole('button', { name: 'Add entry' }))

    await screen.findByRole('list', { name: 'Outlines for cat' })
    expect(t.repo.listEntries()[0].outlines).toEqual([['KA', 'T'], ['KAT']])
  })

  it('falls back to the first filled outline when the ticked row is left blank', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.click(screen.getByRole('button', { name: 'Add another outline' }))
    await user.type(screen.getByRole('textbox', { name: 'Outline 2' }), 'KAT')
    await user.click(screen.getByRole('button', { name: 'Add entry' })) // row 1 (preferred) is blank
    await screen.findByRole('list', { name: 'Outlines for cat' })
    expect(t.repo.listEntries()[0].outlines).toEqual([['KAT']])
  })

  it('removes an outline row, and the preferred mark moves to the first row if it was removed', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KAT'], ['KA', 'T']])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Edit cat' }))
    await user.click(screen.getByRole('button', { name: 'Remove outline 1' }))
    expect(screen.getAllByRole('textbox', { name: /^Outline \d+$/ })).toHaveLength(1)
    expect(screen.getByRole('textbox', { name: 'Outline 1' })).toHaveValue('KA/T')
    expect(screen.getByRole('checkbox', { name: 'Outline 1 is preferred' })).toBeChecked()
  })

  it('points at the bad outline when one is invalid', async () => {
    const user = setup()
    const add = vi.spyOn(t.api, 'addEntry')
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.type(screen.getByRole('textbox', { name: 'Outline 1' }), 'kat')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not a valid outline: "kat"')
    expect(add).not.toHaveBeenCalled()
  })
})

describe('searching the library', () => {
  function seed() {
    for (const [word, outline] of [
      ['cat', 'KAT'],
      ['cats', 'KATS'],
      ['scat', 'SKAT'],
      ['dog', 'TKOG'],
      ['running', 'RUPBG']
    ] as const) {
      t.repo.addEntry(word, [[outline]])
    }
  }

  it('finds words containing the text when the Search button is pressed', async () => {
    const user = setup()
    seed()
    render(<Library />)
    await screen.findByText('dog')
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'cat')
    expect(shownWords()).toHaveLength(5) // not applied until Search is pressed
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(shownWords()).toEqual(['cat', 'cats', 'scat'])
    expect(screen.getByRole('status')).toHaveTextContent('3 entries match “cat”.')
  })

  it('also searches when Enter is pressed', async () => {
    const user = setup()
    seed()
    render(<Library />)
    await screen.findByText('dog')
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'dog{Enter}')
    expect(shownWords()).toEqual(['dog'])
  })

  it('supports * as a wildcard', async () => {
    const user = setup()
    seed()
    render(<Library />)
    await screen.findByText('dog')
    const box = screen.getByRole('searchbox', { name: 'Search' })
    await user.type(box, 'ca*{Enter}')
    expect(shownWords()).toEqual(['cat', 'cats'])
    await user.clear(box)
    await user.type(box, '*ing{Enter}')
    expect(shownWords()).toEqual(['running'])
    await user.clear(box)
    await user.type(box, '*at{Enter}')
    expect(shownWords()).toEqual(['cat', 'scat'])
  })

  it('says when nothing matches, and Clear search brings everything back', async () => {
    const user = setup()
    seed()
    render(<Library />)
    await screen.findByText('dog')
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zebra{Enter}')
    expect(screen.getByText('No entries match your search.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(shownWords()).toHaveLength(5)
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('')
  })

  it('searches within the selected list', async () => {
    const user = setup()
    const list = t.repo.createList('Pets')
    t.repo.addEntry('cat', [['KAT']], [list.id])
    t.repo.addEntry('scat', [['SKAT']])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Pets' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'cat{Enter}')
    expect(shownWords()).toEqual(['cat'])
  })

  it('welcomes a new user with an empty library', async () => {
    setup()
    render(<Library />)
    expect(await screen.findByText(/No entries yet\. Choose “Add an entry”/)).toBeInTheDocument()
  })
})

describe('paging', () => {
  it('splits a long library into pages and keeps the search across them', async () => {
    const user = setup()
    for (let i = 0; i < 30; i++) t.repo.addEntry(`word${String(i).padStart(2, '0')}`, [['KAT']])
    t.repo.addEntry('zebra', [['KAT']])
    render(<Library />)
    await screen.findByText('word00')
    expect(shownWords()).toHaveLength(25)
    expect(screen.getByText(/Page 1 of 2/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(shownWords()).toHaveLength(6)
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await user.type(screen.getByLabelText('Search'), 'zebra{Enter}')
    expect(shownWords()).toEqual(['zebra'])
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull()
  })
})
