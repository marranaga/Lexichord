// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../../src/renderer/src/components/Library'
import { PloverImport } from '../../src/renderer/src/components/PloverImport'
import { installApi, type TestApi } from './helpers'

const DICT =
  '{"KAT":"cat","KA/T":"cat","TKOG":"dog","SKAT":"scat","EU":"I","-T":"the","S-P":"{^ ^}"}'
const dictionaryFile = { name: 'main.json', text: DICT }

let t: TestApi
afterEach(() => {
  cleanup()
  t.close()
  vi.restoreAllMocks()
})

function setup(files: Parameters<typeof installApi>[0] = { files: { openJson: async () => dictionaryFile } }) {
  t = installApi(files)
  return userEvent.setup()
}

async function load(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
  await screen.findByText(/Loaded main\.json/)
}

describe('PloverImport', () => {
  it('asks the user to load a dictionary before offering search or paste', () => {
    const user = setup()
    void user
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    expect(screen.getByRole('button', { name: 'Load Plover dictionary' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Search the dictionary')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Words to add (one per line)')).not.toBeInTheDocument()
  })

  it('loads a dictionary and reports how many words it holds and how many entries were left out', async () => {
    const user = setup()
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await load(user)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loaded main.json: 5 words (1 entry skipped: commands, suffixes and the like).'
    )
    expect(screen.getByLabelText('Search the dictionary')).toBeInTheDocument()
  })

  it('does not change anything when the file dialog is cancelled', async () => {
    const user = setup({ files: { openJson: async () => null } })
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
    await vi.waitFor(() => expect(t.files.openJson).toHaveBeenCalled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains a file that is not a Plover dictionary', async () => {
    const user = setup({ files: { openJson: async () => ({ name: 'notes.json', text: '[1, 2, 3]' }) } })
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('does not look like a Plover dictionary')
    expect(screen.queryByLabelText('Search the dictionary')).not.toBeInTheDocument()
  })

  it('searches the dictionary and shows each match with its outlines', async () => {
    const user = setup()
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await load(user)
    await user.type(screen.getByLabelText('Search the dictionary'), 'cat')

    const results = await screen.findByRole('list', { name: 'Search results' })
    const items = within(results).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('cat')
    expect(items[0]).toHaveTextContent('KAT')
    expect(items[0]).toHaveTextContent('KA/T')
    expect(items[1]).toHaveTextContent('scat')
  })

  it('says when nothing matches', async () => {
    const user = setup()
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await load(user)
    await user.type(screen.getByLabelText('Search the dictionary'), 'zebra')
    expect(await screen.findByText('No words match “zebra”.')).toBeInTheDocument()
  })

  it('adds a searched word to the library with one click', async () => {
    const user = setup()
    const added = vi.fn()
    render(<PloverImport listId={null} listName={null} onAdded={added} />)
    await load(user)
    await user.type(screen.getByLabelText('Search the dictionary'), 'dog')
    await user.click(await screen.findByRole('button', { name: 'Add dog' }))

    expect(await screen.findByText('Added 1 word.')).toBeInTheDocument()
    expect(t.repo.listEntries().map((e) => [e.word, e.outlines])).toEqual([['dog', [['TKOG']]]])
    expect(added).toHaveBeenCalled()
  })

  it('adds pasted words, reports the ones it could not find, and clears the box', async () => {
    const user = setup()
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await load(user)
    await user.type(screen.getByLabelText('Words to add (one per line)'), 'cat{Enter}unicorn{Enter}the')
    await user.click(screen.getByRole('button', { name: 'Add words' }))

    expect(await screen.findByText(/Added 2 words\./)).toBeInTheDocument()
    expect(screen.getByText(/Not in the dictionary: unicorn/)).toBeInTheDocument()
    expect(t.repo.listEntries().map((e) => e.word)).toEqual(['cat', 'the'])
  })

  it('mentions words that were already in the library', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KA']])
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await load(user)
    await user.type(screen.getByLabelText('Words to add (one per line)'), 'cat{Enter}dog')
    await user.click(screen.getByRole('button', { name: 'Add words' }))
    expect(await screen.findByText(/Added 1 word\. 1 was already in your library\./)).toBeInTheDocument()
  })

  it('adds into the selected list and says so', async () => {
    const user = setup()
    const list = t.repo.createList('Starter')
    render(<PloverImport listId={list.id} listName="Starter" onAdded={() => undefined} />)
    await load(user)
    expect(screen.getByText('New words go into “Starter”.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Words to add (one per line)'), 'cat')
    await user.click(screen.getByRole('button', { name: 'Add words' }))
    await screen.findByText(/Added 1 word\./)
    expect(t.repo.listEntries(list.id).map((e) => e.word)).toEqual(['cat'])
  })

  it('does not call the API for an empty word list', async () => {
    const user = setup()
    render(<PloverImport listId={null} listName={null} onAdded={() => undefined} />)
    await load(user)
    const add = vi.spyOn(t.api, 'ploverAddWords')
    await user.click(screen.getByRole('button', { name: 'Add words' }))
    expect(add).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter at least one word')
  })
})

describe('Library with the dictionary import', () => {
  it('shows new words from the dictionary in the library straight away', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Import from a Plover dictionary' }))
    await load(user)
    await user.type(screen.getByLabelText('Words to add (one per line)'), 'cat')
    await user.click(screen.getByRole('button', { name: 'Add words' }))
    expect(await screen.findByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
  })

  it('adds into the list that is selected in the library', async () => {
    const user = setup()
    const list = t.repo.createList('Starter')
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Starter' }))
    await user.click(screen.getByRole('button', { name: 'Import from a Plover dictionary' }))
    await load(user)
    expect(screen.getByText('New words go into “Starter”.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Words to add (one per line)'), 'dog')
    await user.click(screen.getByRole('button', { name: 'Add words' }))
    await screen.findByText(/Added 1 word\./)
    expect(t.repo.listEntries(list.id).map((e) => e.word)).toEqual(['dog'])
  })
})
