// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Home } from '../../src/renderer/src/components/Home'
import { installApi, type TestApi } from './helpers'

let t: TestApi
afterEach(() => {
  cleanup()
  t.close()
})

describe('the home page', () => {
  it('invites a new user to build a library, with practising disabled', async () => {
    t = installApi()
    render(<Home onNavigate={vi.fn()} />)
    expect(await screen.findByText('Add a few words first, then come back to practise.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Start practising' })).toBeDisabled()
  })

  it('shows how many words are due and starts a quiz from the main button', async () => {
    t = installApi({ state: { path: 'COM3', status: 'connected' } })
    t.repo.addEntry('cat', [['KAT']])
    t.repo.addEntry('dog', [['TKOG']])
    const onNavigate = vi.fn()
    render(<Home onNavigate={onNavigate} />)
    const start = await screen.findByRole('button', { name: 'Practise 2 words due' })
    await userEvent.setup().click(start)
    expect(onNavigate).toHaveBeenCalledWith('quiz')
  })
})
