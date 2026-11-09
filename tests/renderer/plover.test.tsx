// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { strokeFromKeys } from '../../src/core/steno/keys'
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

interface ImportProps {
  listId?: number | null
  listName?: string | null
  onAdded?: () => void
  onClose?: () => void
}

function renderImport(props: ImportProps = {}) {
  return render(
    <PloverImport
      listId={props.listId ?? null}
      listName={props.listName ?? null}
      onAdded={props.onAdded ?? (() => undefined)}
      onClose={props.onClose ?? (() => undefined)}
    />
  )
}

async function load(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
  await screen.findByText(/Loaded main\.json/)
}

const shownWords = () =>
  within(screen.getByRole('list', { name: 'Dictionary words' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.word')?.textContent)

describe('PloverImport', () => {
  it('asks the user to load a dictionary before offering anything to import', () => {
    setup()
    renderImport()
    expect(screen.getByRole('button', { name: 'Load Plover dictionary' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Filter the dictionary')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Import all/ })).not.toBeInTheDocument()
  })

  it('loads a dictionary, says nothing is imported yet, and lists the words', async () => {
    const user = setup()
    renderImport()
    await load(user)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loaded main.json: 5 words (1 entry skipped: commands, suffixes and the like). Nothing is in your library until you import it.'
    )
    await screen.findByRole('list', { name: 'Dictionary words' })
    expect(shownWords()).toEqual(['cat', 'dog', 'I', 'scat', 'the'])
    const first = within(screen.getByRole('list', { name: 'Dictionary words' })).getAllByRole('listitem')[0]
    expect(first).toHaveTextContent('KAT')
    expect(first).toHaveTextContent('KA/T')
    expect(t.repo.listEntries()).toEqual([])
  })

  it('does not change anything when the file dialog is cancelled', async () => {
    const user = setup({ files: { openJson: async () => null } })
    renderImport()
    await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
    await vi.waitFor(() => expect(t.files.openJson).toHaveBeenCalled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains a file that is not a Plover dictionary', async () => {
    const user = setup({ files: { openJson: async () => ({ name: 'notes.json', text: '[1, 2, 3]' }) } })
    renderImport()
    await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('does not look like a Plover dictionary')
    expect(screen.queryByLabelText('Filter the dictionary')).not.toBeInTheDocument()
  })

  it('filters the list and says how many words match', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.type(screen.getByLabelText('Filter the dictionary'), 'cat')
    await screen.findByText('2 words match “cat”.')
    expect(shownWords()).toEqual(['cat', 'scat'])
  })

  it('says when nothing matches', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.type(screen.getByLabelText('Filter the dictionary'), 'zebra')
    expect(await screen.findByText('No words match “zebra”.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Import all/ })).toBeDisabled()
  })

  it('imports the ticked words, nothing else, and clears the ticks', async () => {
    const user = setup()
    const added = vi.fn()
    renderImport({ onAdded: added })
    await load(user)
    expect(screen.getByRole('button', { name: 'Import selected (0)' })).toBeDisabled()
    await user.click(await screen.findByRole('checkbox', { name: 'Select dog' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select the' }))
    await user.click(screen.getByRole('button', { name: 'Import selected (2)' }))

    expect(await screen.findByText('Added 2 words.')).toBeInTheDocument()
    expect(t.repo.listEntries().map((e) => e.word)).toEqual(['dog', 'the'])
    expect(added).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Import selected (0)' })).toBeInTheDocument()
  })

  it('selects every word on the page at once', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.click(await screen.findByRole('checkbox', { name: 'Select all on this page' }))
    expect(screen.getByRole('button', { name: 'Import selected (5)' })).toBeEnabled()
  })

  it('asks before importing everything, then imports every word', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.click(await screen.findByRole('button', { name: 'Import all 5 words' }))
    expect(t.repo.listEntries()).toEqual([]) // nothing yet: still confirming
    await user.click(screen.getByRole('button', { name: 'Confirm import' }))
    expect(await screen.findByText('Added 5 words.')).toBeInTheDocument()
    expect(t.repo.listEntries().map((e) => e.word)).toEqual(['cat', 'dog', 'I', 'scat', 'the'])
  })

  it('can back out of importing everything', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.click(await screen.findByRole('button', { name: 'Import all 5 words' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Confirm import' })).not.toBeInTheDocument()
    expect(t.repo.listEntries()).toEqual([])
  })

  it('imports only the words the filter matches with the import-all button', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.type(screen.getByLabelText('Filter the dictionary'), 'cat')
    await user.click(await screen.findByRole('button', { name: 'Import all 2 matching' }))
    await user.click(screen.getByRole('button', { name: 'Confirm import' }))
    await screen.findByText('Added 2 words.')
    expect(t.repo.listEntries().map((e) => e.word)).toEqual(['cat', 'scat'])
  })

  it('pages through a long dictionary and keeps ticks from earlier pages', async () => {
    const entries: Record<string, string> = {}
    const keys = ['S-', 'T-', 'K-', 'P-', 'W-', 'H-', 'R-', 'A-'] as const
    for (let mask = 1; mask <= 150; mask++) {
      entries[strokeFromKeys(keys.filter((_, i) => mask & (1 << i)))] = `item${String(mask).padStart(3, '0')}`
    }
    const user = setup({
      files: { openJson: async () => ({ name: 'big.json', text: JSON.stringify(entries) }) }
    })
    renderImport()
    await user.click(screen.getByRole('button', { name: 'Load Plover dictionary' }))
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select item001' }))
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(screen.queryByRole('checkbox', { name: 'Select item001' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: 'Select item150' }))
    await user.click(screen.getByRole('button', { name: 'Import selected (2)' }))
    await screen.findByText('Added 2 words.')
    expect(t.repo.listEntries().map((e) => e.word)).toEqual(['item001', 'item150'])
  })

  it('adds pasted words, reports the ones it could not find, and clears the box', async () => {
    const user = setup()
    renderImport()
    await load(user)
    await user.type(
      screen.getByLabelText('Or paste words to add (one per line)'),
      'cat{Enter}unicorn{Enter}the'
    )
    await user.click(screen.getByRole('button', { name: 'Add words' }))

    expect(await screen.findByText(/Added 2 words\./)).toBeInTheDocument()
    expect(screen.getByText(/Not in the dictionary: unicorn/)).toBeInTheDocument()
    expect(t.repo.listEntries().map((e) => e.word)).toEqual(['cat', 'the'])
  })

  it('mentions words that were already in the library', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KA']])
    renderImport()
    await load(user)
    await user.click(await screen.findByRole('button', { name: 'Import all 5 words' }))
    await user.click(screen.getByRole('button', { name: 'Confirm import' }))
    expect(await screen.findByText(/Added 4 words\. 1 was already in your library\./)).toBeInTheDocument()
  })

  it('imports into the selected list and says so', async () => {
    const user = setup()
    const list = t.repo.createList('Starter')
    renderImport({ listId: list.id, listName: 'Starter' })
    await load(user)
    expect(screen.getByText('New words go into “Starter”.')).toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: 'Select cat' }))
    await user.click(screen.getByRole('button', { name: 'Import selected (1)' }))
    await screen.findByText(/Added 1 word\./)
    expect(t.repo.listEntries(list.id).map((e) => e.word)).toEqual(['cat'])
  })

  it('does not call the API for an empty paste', async () => {
    const user = setup()
    renderImport()
    await load(user)
    const add = vi.spyOn(t.api, 'ploverAddWords')
    await user.click(screen.getByRole('button', { name: 'Add words' }))
    expect(add).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter at least one word')
  })

  it('goes back to the library', async () => {
    const user = setup()
    const close = vi.fn()
    renderImport({ onClose: close })
    await user.click(screen.getByRole('button', { name: 'Back to library' }))
    expect(close).toHaveBeenCalled()
  })
})

describe('Library with the dictionary import', () => {
  it('opens the import as its own screen and returns to a library that shows the new words', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Import from a Plover dictionary' }))
    expect(screen.queryByRole('button', { name: 'Import CSV' })).not.toBeInTheDocument()
    await load(user)
    await user.click(await screen.findByRole('checkbox', { name: 'Select cat' }))
    await user.click(screen.getByRole('button', { name: 'Import selected (1)' }))
    await screen.findByText(/Added 1 word\./)
    await user.click(screen.getByRole('button', { name: 'Back to library' }))
    expect(await screen.findByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'All entries' })).toBeInTheDocument()
  })

  it('imports into the list that is selected in the library', async () => {
    const user = setup()
    const list = t.repo.createList('Starter')
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Starter' }))
    await user.click(screen.getByRole('button', { name: 'Import from a Plover dictionary' }))
    await load(user)
    expect(screen.getByText('New words go into “Starter”.')).toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: 'Select dog' }))
    await user.click(screen.getByRole('button', { name: 'Import selected (1)' }))
    await screen.findByText(/Added 1 word\./)
    expect(t.repo.listEntries(list.id).map((e) => e.word)).toEqual(['dog'])
  })
})
