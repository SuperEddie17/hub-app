import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { GitHubError } from '../lib/github'
import { App } from './App'
import { STORAGE_KEY } from './session'
import { REPO, fakeClients } from './test-utils'

const STORED = { token: 'github_pat_ulozeny', owner: 'SuperEddie17', repo: 'task-manager' }

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

function fillAndSubmit(token: string, options: { remember?: boolean; repo?: string } = {}) {
  fireEvent.input(screen.getByLabelText('Fine-grained token'), { target: { value: token } })
  if (options.repo !== undefined) {
    fireEvent.input(screen.getByLabelText('Repo hubu'), { target: { value: options.repo } })
  }
  if (options.remember === false) fireEvent.click(screen.getByLabelText(/Zůstat přihlášen/))
  fireEvent.click(screen.getByRole('button', { name: 'Přihlásit' }))
}

describe('App – přihlášení', () => {
  it('bez tokenu ukáže přihlášení s předvyplněným repem hubu', () => {
    render(<App createClient={fakeClients().createClient} />)
    expect(screen.getByRole('heading', { name: 'Hub' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Přihlášení' })).toBeTruthy()
    expect((screen.getByLabelText('Repo hubu') as HTMLInputElement).value).toBe(
      'SuperEddie17/task-manager',
    )
    expect((screen.getByLabelText('Fine-grained token') as HTMLInputElement).type).toBe('password')
  })

  it('úspěšné přihlášení uloží token a ukáže repo a odhlášení', async () => {
    render(<App createClient={fakeClients().createClient} />)
    fillAndSubmit('github_pat_novy')
    await screen.findByRole('button', { name: 'Odhlásit' })
    expect(screen.getByText(REPO.fullName, { selector: '.topbar-repo' })).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      token: 'github_pat_novy',
      owner: 'SuperEddie17',
      repo: 'task-manager',
    })
  })

  it('bez „Zůstat přihlášen“ uloží token jen do sessionStorage', async () => {
    render(<App createClient={fakeClients().createClient} />)
    fillAndSubmit('github_pat_novy', { remember: false })
    await screen.findByRole('button', { name: 'Odhlásit' })
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).not.toBeNull()
  })

  it('neplatný token zobrazí srozumitelnou chybu a nic neuloží', async () => {
    const { createClient } = fakeClients(new GitHubError('unauthorized', 401))
    render(<App createClient={createClient} />)
    fillAndSubmit('github_pat_spatny')
    expect((await screen.findByRole('alert')).textContent).toBe('Token je neplatný nebo vypršel.')
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('validuje prázdný token a špatné repo bez volání API', async () => {
    const { createClient, tokens } = fakeClients()
    render(<App createClient={createClient} />)
    fillAndSubmit('  ')
    expect((await screen.findByRole('alert')).textContent).toBe('Vlož token.')
    fillAndSubmit('github_pat_x', { repo: 'jen-repo' })
    expect((await screen.findByRole('alert')).textContent).toContain('owner/repo')
    expect(tokens).toEqual([])
  })

  it('klasický token ukáže varování', async () => {
    render(<App createClient={fakeClients().createClient} />)
    fillAndSubmit('ghp_klasicky')
    expect(await screen.findByText(/klasický token/)).toBeTruthy()
  })

  it('odhlášení smaže token z prohlížeče a vrátí na přihlášení', async () => {
    render(<App createClient={fakeClients().createClient} />)
    fillAndSubmit('github_pat_novy')
    fireEvent.click(await screen.findByRole('button', { name: 'Odhlásit' }))
    expect(screen.getByRole('heading', { name: 'Přihlášení' })).toBeTruthy()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })
})

describe('App – uložené přihlášení', () => {
  it('po startu ověří uložený token a přihlásí', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    const { createClient, tokens } = fakeClients()
    render(<App createClient={createClient} />)
    expect(screen.getByText('Ověřuji přihlášení…')).toBeTruthy()
    await screen.findByRole('button', { name: 'Odhlásit' })
    expect(tokens).toEqual([STORED.token])
  })

  it('vypršelý uložený token smaže a vysvětlí proč', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    render(<App createClient={fakeClients(new GitHubError('unauthorized', 401)).createClient} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Byl jsi odhlášen: Token je neplatný nebo vypršel.')
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('při výpadku sítě uložený token nechá', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    render(<App createClient={fakeClients(new GitHubError('network')).createClient} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Uložené přihlášení zůstalo')
    await waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull())
  })
})
