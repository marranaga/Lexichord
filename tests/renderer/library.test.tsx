// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeviceBar } from '../../src/renderer/src/components/DeviceBar'
import { Library } from '../../src/renderer/src/components/Library'
import { installApi, type TestApi } from './helpers'

let t: TestApi
beforeEach(() => {
  t = installApi()
})
afterEach(() => {
  cleanup()
  t.close()
  vi.restoreAllMocks()
})

type User = ReturnType<typeof userEvent.setup>

const outlineBox = (n: number) => screen.getByRole('textbox', { name: `Outline ${n}` })

/** Types outlines into the rows of the open form, adding rows as needed. */
async function fillOutlines(user: User, outlines: string[]) {
  for (const [i, outline] of outlines.entries()) {
    if (i > 0) await user.click(screen.getByRole('button', { name: 'Add another outline' }))
    await user.clear(outlineBox(i + 1))
    await user.type(outlineBox(i + 1), outline)
  }
}

async function openAddPage(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
}

async function addEntry(user: User, word: string, outlines: string[]) {
  if (!screen.queryByLabelText('Word')) await openAddPage(user)
  await user.clear(screen.getByLabelText('Word'))
  await user.type(screen.getByLabelText('Word'), word)
  await fillOutlines(user, outlines)
  await user.click(screen.getByRole('button', { name: 'Add entry' }))
}

describe('Library: entries', () => {
  it('adds an entry with two outlines and marks the first as preferred', async () => {
    const user = userEvent.setup()
    render(<Library />)
    await addEntry(user, 'cat', ['KAT', 'KA/T'])

    const outlines = await screen.findByRole('list', { name: 'Outlines for cat' })
    const items = within(outlines).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('KAT')
    expect(items[0]).toHaveTextContent('preferred')
    expect(items[1]).toHaveTextContent('KA/T')
    expect(items[1]).not.toHaveTextContent('preferred')
    expect(screen.queryByLabelText('Word')).not.toBeInTheDocument() // back on the library page
  })

  it('shows an inline error for an invalid outline and does not call the API', async () => {
    const user = userEvent.setup()
    const add = vi.spyOn(t.api, 'addEntry')
    render(<Library />)
    await addEntry(user, 'cat', ['kat'])

    expect(await screen.findByRole('alert')).toHaveTextContent('Not a valid outline: "kat"')
    expect(add).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Word')).toHaveValue('cat')
  })

  it('explains a missing outline without calling the API', async () => {
    const user = userEvent.setup()
    const add = vi.spyOn(t.api, 'addEntry')
    render(<Library />)
    await openAddPage(user)
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter at least one outline')
    expect(add).not.toHaveBeenCalled()
  })

  it('shows the repository error for a duplicate word', async () => {
    const user = userEvent.setup()
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    await screen.findByRole('list', { name: 'Outlines for cat' })
    await addEntry(user, 'cat', ['KA'])
    expect(await screen.findByRole('alert')).toHaveTextContent('"cat" is already in the library')
  })

  it('normalizes outlines the way Plover writes them', async () => {
    const user = userEvent.setup()
    render(<Library />)
    await addEntry(user, 'tees', ['TS'])
    const outlines = await screen.findByRole('list', { name: 'Outlines for tees' })
    expect(outlines).toHaveTextContent('T-S')
  })

  it('asks for confirmation in a modal before deleting and only deletes on confirm', async () => {
    const user = userEvent.setup()
    t.repo.addEntry('cat', [['KAT']])
    const del = vi.spyOn(t.api, 'deleteEntry')
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Delete cat' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete “cat”?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(del).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete cat' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete cat' }))
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }))
    expect(del).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByText('cat')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the delete modal with Escape without deleting', async () => {
    const user = userEvent.setup()
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Delete cat' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(t.repo.listEntries()).toHaveLength(1)
  })

  it('gives the delete button a trash icon and the danger style', async () => {
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    const button = await screen.findByRole('button', { name: 'Delete cat' })
    expect(button).toHaveClass('danger')
    expect(button.querySelector('svg')).not.toBeNull()
  })

  it('edits an entry, including which outline is preferred', async () => {
    const user = userEvent.setup()
    t.repo.addEntry('cat', [['KAT'], ['KA', 'T']])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Edit cat' }))
    expect(outlineBox(1)).toHaveValue('KAT')
    expect(outlineBox(2)).toHaveValue('KA/T')
    expect(screen.getByRole('checkbox', { name: 'Outline 1 is preferred' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Outline 2 is preferred' }))
    expect(screen.getByRole('checkbox', { name: 'Outline 1 is preferred' })).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const items = within(await screen.findByRole('list', { name: 'Outlines for cat' })).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('KA/T')
    expect(items[0]).toHaveTextContent('preferred')
  })
})

describe('Library: lists', () => {
  it('shows an entry under every list it belongs to', async () => {
    const user = userEvent.setup()
    t.repo.createList('One')
    t.repo.createList('Two')
    t.repo.addEntry('dog', [['TKOG']]) // in no list
    render(<Library />)
    await openAddPage(user)
    await user.click(screen.getByLabelText('One'))
    await user.click(screen.getByLabelText('Two'))
    await addEntry(user, 'cat', ['KAT'])
    await screen.findByRole('list', { name: 'Outlines for cat' })

    for (const name of ['One', 'Two']) {
      await user.click(screen.getByRole('button', { name }))
      expect(await screen.findByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
      expect(screen.queryByRole('list', { name: 'Outlines for dog' })).not.toBeInTheDocument()
    }
    await user.click(screen.getByRole('button', { name: 'All entries' }))
    expect(await screen.findByRole('list', { name: 'Outlines for dog' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
  })

  it('creates a list and reports a duplicate name', async () => {
    const user = userEvent.setup()
    render(<Library />)
    await user.type(await screen.findByLabelText('New list name'), 'Briefs')
    await user.click(screen.getByRole('button', { name: 'Add list' }))
    expect(await screen.findByRole('button', { name: 'Briefs' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('New list name'), 'Briefs')
    await user.click(screen.getByRole('button', { name: 'Add list' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists')
  })

  it('renames and deletes the selected list, keeping its entries', async () => {
    const user = userEvent.setup()
    const list = t.repo.createList('Old')
    t.repo.addEntry('cat', [['KAT']], [list.id])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Old' }))
    await user.click(screen.getByRole('button', { name: 'Rename list' }))
    await user.clear(screen.getByLabelText('List name'))
    await user.type(screen.getByLabelText('List name'), 'New')
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByRole('button', { name: 'New' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete list' }))
    await user.click(screen.getByRole('button', { name: 'Confirm delete list' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'New' })).not.toBeInTheDocument())
    expect(await screen.findByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
  })
})

describe('Library: CSV import and export', () => {
  const FILE =
    'word,outlines,list\ncat,KAT,Briefs\ndog,TKOG,\nbad,kat,\nsun,SUPB,\n'

  it('imports a CSV and reports what was added, created, skipped, and unreadable', async () => {
    t.close()
    t = installApi({ files: { openText: async () => FILE } })
    t.repo.addEntry('sun', [['SUPB']])
    const user = userEvent.setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Import CSV' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Imported 2 entries; created 1 list; skipped 1 already in your library.'
    )
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('1 row could not be imported')
    expect(alert).toHaveTextContent('Line 4')
    expect(alert).toHaveTextContent('"kat"')
    expect(await screen.findByRole('list', { name: 'Outlines for cat' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Briefs' })).toBeInTheDocument()
  })

  it('says when words you already had were added to the lists in the file', async () => {
    t.close()
    t = installApi({ files: { openText: async () => 'word,outlines,list\ncat,KAT,Briefs\n' } })
    t.repo.addEntry('cat', [['KA']])
    const user = userEvent.setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Import CSV' }))
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Imported 0 entries; created 1 list; skipped 1 already in your library (1 added to lists).'
    )
  })

  it('says nothing when the import dialog is cancelled', async () => {
    const user = userEvent.setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Import CSV' }))
    expect(t.files.openText).toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows why an import failed, for example a file that is too large', async () => {
    t.close()
    t = installApi({
      files: {
        openText: async () => {
          throw Object.assign(new Error('That file is too large to import.'), {
            code: 'file_too_large'
          })
        }
      }
    })
    const user = userEvent.setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Import CSV' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That file is too large to import.')
  })

  it('exports the selected list, or the whole library when none is selected', async () => {
    const user = userEvent.setup()
    const list = t.repo.createList('Briefs')
    t.repo.addEntry('cat', [['KAT']], [list.id])
    t.repo.addEntry('dog', [['TKOG']])
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Export CSV' }))
    expect(t.files.saveText).toHaveBeenLastCalledWith(
      'lexichord-library.csv',
      expect.stringContaining('dog,TKOG,')
    )
    expect(await screen.findByRole('status')).toHaveTextContent('Saved the CSV file.')

    await user.click(screen.getByRole('button', { name: 'Briefs' }))
    await user.click(screen.getByRole('button', { name: 'Export CSV' }))
    await vi.waitFor(() =>
      expect(t.files.saveText).toHaveBeenLastCalledWith(
        'lexichord-Briefs.csv',
        expect.not.stringContaining('dog')
      )
    )
  })

  it('does not claim a save when the save dialog is cancelled', async () => {
    t.close()
    t = installApi({ files: { saveText: async () => false } })
    const user = userEvent.setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Export CSV' }))
    await vi.waitFor(() => expect(t.files.saveText).toHaveBeenCalled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

describe('DeviceBar', () => {
  it('announces a busy port with the hint to close Plover', async () => {
    t.close()
    t = installApi({
      state: { path: 'COM3', status: 'busy', detail: 'Close Plover or any program using this port.' },
      ports: [{ path: 'COM3', label: 'COM3 — Test' }]
    })
    render(<DeviceBar />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Close Plover')
    expect(screen.getByRole('status')).toHaveTextContent('Port busy')
  })

  it('shows the last stroke received, so a student can see what the machine sent', async () => {
    render(<DeviceBar />)
    await screen.findByRole('status')
    const readout = screen.getByText(/Last stroke:/)
    expect(readout).toHaveTextContent('Last stroke: none yet')
    act(() => t.emitStroke('KAT'))
    expect(readout).toHaveTextContent('Last stroke: KAT')
    act(() => t.emitStroke('*'))
    expect(readout).toHaveTextContent('Last stroke: *')
  })

  it('updates the status as the machine connects and disconnects', async () => {
    render(<DeviceBar />)
    expect(await screen.findByRole('status')).toHaveTextContent('Disconnected')
    act(() => t.emitStatus('connected'))
    expect(screen.getByRole('status')).toHaveTextContent('Connected')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('lets the user choose a port', async () => {
    const user = userEvent.setup()
    t.close()
    t = installApi({ ports: [{ path: 'COM3', label: 'COM3 — Test' }] })
    const select = vi.spyOn(t.api, 'deviceSelect')
    render(<DeviceBar />)
    await screen.findByRole('option', { name: 'COM3 — Test' })
    await user.selectOptions(screen.getByLabelText('Steno machine port'), 'COM3')
    expect(select).toHaveBeenCalledWith('COM3')
  })
})

describe('accessibility', () => {
  it('labels every control and makes every control reachable by Tab', async () => {
    const user = userEvent.setup()
    t.close()
    t = installApi({ ports: [{ path: 'COM3', label: 'COM3 — Test' }] })
    const list = t.repo.createList('Briefs')
    t.repo.addEntry('cat', [['KAT'], ['KA', 'T']], [list.id])
    const { container } = render(
      <>
        <DeviceBar />
        <Library />
      </>
    )
    await screen.findByRole('list', { name: 'Outlines for cat' })
    await user.click(screen.getByRole('button', { name: 'Briefs' }))

    const controls = Array.from(
      container.querySelectorAll<HTMLElement>('button, input, select, textarea')
    ).filter((el) => !(el as HTMLButtonElement).disabled)
    expect(controls.length).toBeGreaterThan(8)
    for (const control of controls) {
      const labelled =
        (control as HTMLInputElement).labels?.length ||
        control.getAttribute('aria-label') ||
        control.textContent?.trim()
      expect(labelled, control.outerHTML).toBeTruthy()
      expect(control.getAttribute('tabindex'), control.outerHTML).not.toBe('-1')
    }

    const reached = new Set<Element | null>()
    for (let i = 0; i < controls.length + 2; i++) {
      await user.tab()
      reached.add(document.activeElement)
    }
    for (const control of controls) expect(reached, control.outerHTML).toContain(control)
  })
})
