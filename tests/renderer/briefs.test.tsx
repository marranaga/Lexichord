// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../../src/renderer/src/components/Library'
import { Quiz } from '../../src/renderer/src/components/Quiz'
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
  within(screen.getByRole('list', { name: 'Entries' }))
    .getAllByRole('listitem')
    .filter((li) => li.querySelector('.word'))
    .map((li) => li.querySelector('.word')?.textContent)

describe('briefs in the library', () => {
  it('adds an entry as a brief, with a phrase as the word', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'as soon as possible')
    await user.type(screen.getByRole('textbox', { name: 'Outline 1' }), 'A/SPA')
    await user.click(screen.getByRole('checkbox', { name: /This is a brief/ }))
    await user.click(screen.getByRole('button', { name: 'Add entry' }))

    await screen.findByRole('list', { name: 'Outlines for as soon as possible' })
    expect(t.repo.listEntries().map((e) => [e.word, e.isBrief])).toEqual([
      ['as soon as possible', true]
    ])
  })

  it('adds a plain word by default', async () => {
    const user = setup()
    render(<Library />)
    await user.click(await screen.findByRole('button', { name: 'Add an entry' }))
    await user.type(screen.getByLabelText('Word'), 'cat')
    await user.type(screen.getByRole('textbox', { name: 'Outline 1' }), 'KAT')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    await screen.findByRole('list', { name: 'Outlines for cat' })
    expect(t.repo.listEntries().map((e) => e.isBrief)).toEqual([false])
  })

  it('labels briefs in the list and lets an entry be changed into one', async () => {
    const user = setup()
    t.repo.addEntry('btw', [['PW', 'TW']], [], true)
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    const item = (await screen.findByText('btw')).closest('li') as HTMLElement
    expect(within(item).getByText('brief')).toBeInTheDocument()
    const cat = screen.getByText('cat').closest('li') as HTMLElement
    expect(within(cat).queryByText('brief')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit cat' }))
    await user.click(screen.getByRole('checkbox', { name: /This is a brief/ }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await vi.waitFor(() =>
      expect(t.repo.listEntries().map((e) => [e.word, e.isBrief])).toEqual([
        ['btw', true],
        ['cat', true]
      ])
    )
  })

  it('shows all entries, only words, or only briefs', async () => {
    const user = setup()
    t.repo.addEntry('btw', [['PW', 'TW']], [], true)
    t.repo.addEntry('cat', [['KAT']])
    render(<Library />)
    await screen.findByText('btw')
    expect(shownWords()).toEqual(['btw', 'cat'])

    await user.selectOptions(screen.getByLabelText('Show'), 'briefs')
    expect(shownWords()).toEqual(['btw'])
    await user.selectOptions(screen.getByLabelText('Show'), 'words')
    expect(shownWords()).toEqual(['cat'])
    await user.selectOptions(screen.getByLabelText('Show'), 'all')
    expect(shownWords()).toEqual(['btw', 'cat'])
  })
})

describe('briefs in the quiz setup', () => {
  it('asks the API only for briefs when "Briefs only" is chosen', async () => {
    const user = setup()
    t.repo.addEntry('btw', [['PW', 'TW']], [], true)
    t.repo.addEntry('cat', [['KAT']])
    const cards = vi.spyOn(t.api, 'cardsForQuiz')
    render(<Quiz />)
    await user.selectOptions(await screen.findByLabelText('Practise'), 'briefs')
    await user.selectOptions(screen.getByLabelText('Mode'), 'smart')
    await user.click(screen.getByLabelText('Only entries that are due')) // include not-yet-due entries too
    await user.click(screen.getByRole('button', { name: 'Start quiz' }))
    await screen.findByRole('heading', { name: 'btw' })
    expect(cards).toHaveBeenCalledWith(null, false, 20, 'briefs')
  })

  it('defaults to every kind of entry', async () => {
    const user = setup()
    t.repo.addEntry('cat', [['KAT']])
    const cards = vi.spyOn(t.api, 'cardsForQuiz')
    render(<Quiz />)
    await user.selectOptions(await screen.findByLabelText('Mode'), 'smart')
    await user.click(screen.getByRole('button', { name: 'Start quiz' }))
    await vi.waitFor(() => expect(cards).toHaveBeenCalledWith(null, true, 20, 'all'))
  })
})
