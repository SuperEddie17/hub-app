import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { GitHubError } from '../lib/github'
import { parseItem } from '../lib/item'
import { App } from './App'
import { PROJECT_KEY, STORAGE_KEY } from './session'
import { REPO, fakeClients, fakeSha, type HubFiles, type WriteCall } from './test-utils'

const STORED = { token: 'github_pat_ulozeny', owner: 'SuperEddie17', repo: 'task-manager' }

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '', '/')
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

describe('App – výběr projektu', () => {
  function loggedIn(files?: HubFiles) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    render(<App createClient={fakeClients(REPO, files).createClient} />)
  }

  it('po přihlášení ukáže všechny projekty s názvem a stavem', async () => {
    loggedIn()
    const list = await screen.findByRole('list', { name: 'Projekty' })
    const items = [...list.querySelectorAll('button')].map((b) => b.textContent)
    expect(items).toEqual(['Hub Apphubaktivní', 'Osobnímeaktivní', 'Stará aplikaceoldarchivovaný'])
  })

  it('archivovaný projekt je vizuálně odlišený', async () => {
    loggedIn()
    const old = await screen.findByRole('button', { name: /Stará aplikace/ })
    expect(old.className).toContain('project-archived')
    expect(screen.getByRole('button', { name: /Hub App/ }).className).toContain('project-active')
  })

  it('výběr projekt otevře a zapamatuje', async () => {
    loggedIn()
    fireEvent.click(await screen.findByRole('button', { name: /Hub App/ }))
    expect(await screen.findByRole('heading', { name: 'Hub App' })).toBeTruthy()
    expect(location.hash).toBe('#/p/hub-app')
    await waitFor(() => expect(localStorage.getItem(PROJECT_KEY)).toBe('hub-app'))
  })

  it('po znovuotevření aplikace otevře naposledy vybraný projekt', async () => {
    localStorage.setItem(PROJECT_KEY, 'me')
    loggedIn()
    expect(await screen.findByRole('heading', { name: 'Osobní' })).toBeTruthy()
    expect(location.hash).toBe('#/p/me')
    fireEvent.click(screen.getByRole('link', { name: '← Projekty' }))
    expect(await screen.findByRole('list', { name: 'Projekty' })).toBeTruthy()
    await waitFor(() => expect(localStorage.getItem(PROJECT_KEY)).toBeNull())
  })

  it('zapamatovaný projekt, který z hubu zmizel, zapomene', async () => {
    localStorage.setItem(PROJECT_KEY, 'smazany')
    loggedIn()
    expect(await screen.findByRole('list', { name: 'Projekty' })).toBeTruthy()
    await waitFor(() => expect(localStorage.getItem(PROJECT_KEY)).toBeNull())
  })

  it('odhlášení zapomene i vybraný projekt', async () => {
    localStorage.setItem(PROJECT_KEY, 'me')
    loggedIn()
    await screen.findByRole('heading', { name: 'Osobní' })
    fireEvent.click(screen.getByRole('button', { name: 'Odhlásit' }))
    expect(localStorage.getItem(PROJECT_KEY)).toBeNull()
  })

  it('chyba načítání nabídne opakování', async () => {
    loggedIn({})
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Projekty se nepodařilo načíst')
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeTruthy()
  })
})

describe('App – nástěnka', () => {
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/tasks/hub-aaaaa.md':
      '---\nid: hub-aaaaa\ntitle: Přihlášení\nstatus: in-progress\npriority: high\nassignee: agent:claude-code\nblocked: čeká na schválení plánu\n---\n',
    'projects/hub-app/tasks/hub-bbbbb.md':
      '---\nid: hub-bbbbb\ntitle: Kanban\nstatus: todo\npriority: medium\nassignee:\nblocked:\n---\n',
    'projects/hub-app/tasks/hub-ccccc.md':
      '---\nid: hub-ccccc\ntitle: Zrušená věc\nstatus: cancelled\n---\n',
  }

  async function openBoard() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    localStorage.setItem(PROJECT_KEY, 'hub-app')
    render(<App createClient={fakeClients(REPO, FILES).createClient} />)
    return screen.findByRole('list', { name: 'Nástěnka' })
  }

  function column(name: string) {
    return screen.getByRole('listitem', { name })
  }

  it('ukáže tasky ve sloupcích podle stavu', async () => {
    await openBoard()
    expect(column('In Progress').textContent).toContain('Přihlášení')
    expect(column('ToDo').textContent).toContain('Kanban')
    expect(screen.queryByRole('listitem', { name: 'Cancelled' })).toBeNull()
  })

  it('karta ukazuje title, prioritu, assignee a blokaci', async () => {
    await openBoard()
    const card = column('In Progress').querySelector('[data-id="hub-aaaaa"]')!
    expect(card.className).toContain('card-blocked')
    expect(card.textContent).toContain('hub-aaaaa')
    expect(card.textContent).toContain('high')
    expect(card.textContent).toContain('agent:claude-code')
    expect(card.textContent).toContain('Blokováno: čeká na schválení plánu')
    const other = column('ToDo').querySelector('[data-id="hub-bbbbb"]')!
    expect(other.className).not.toContain('card-blocked')
  })

  it('filtr zobrazí zrušené', async () => {
    await openBoard()
    fireEvent.click(screen.getByLabelText('Zobrazit zrušené'))
    expect(column('Cancelled').textContent).toContain('Zrušená věc')
  })
})

describe('App – detail položky', () => {
  const TASK = `---
id: hub-aaaaa
title: Přihlášení
status: review
priority: high
parent: hub-sssss
assignee: agent:claude-code
repo:
pr: https://github.com/SuperEddie17/hub-app/pull/4
blocked: čeká na Ownera
plan-approval: true
claimed-at: 2026-11-29T13:21:00Z
labels: [auth, ui]
created: 2026-11-29
---
# Přihlášení

## Popis
Owner vloží **token**. <script>window.hacked = true</script>

## Acceptance Criteria
- [x] Neplatný token zobrazí chybu.

## Implementation Plan

## Log
- 2026-11-29 agent:claude-code: Claim.
`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/tasks/hub-aaaaa.md': TASK,
    'projects/hub-app/stories/hub-sssss.md':
      '---\nid: hub-sssss\ntitle: Přehled práce\nstatus: todo\n---\n# Přehled práce\n\n## Popis\nStory.\n',
  }

  function start(hash: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, FILES).createClient} />)
  }

  it('z karty na nástěnce otevře detail a jde se vrátit', async () => {
    start('#/p/hub-app')
    const link = await screen.findByRole('link', { name: /Přihlášení/ })
    expect(link.getAttribute('href')).toBe('#/p/hub-app/item/hub-aaaaa')
    location.hash = link.getAttribute('href')!
    expect(await screen.findByRole('heading', { name: 'Přihlášení', level: 2 })).toBeTruthy()
    location.hash = screen.getByRole('link', { name: '← Nástěnka' }).getAttribute('href')!
    expect(await screen.findByRole('list', { name: 'Nástěnka' })).toBeTruthy()
  })

  it('detail jde otevřít přímo z URL a ukáže pole hlavičky', async () => {
    start('#/p/hub-app/item/hub-aaaaa')
    await screen.findByRole('heading', { name: 'Přihlášení', level: 2 })
    const fields = document.querySelector('.fields')!.textContent!
    expect(fields).toContain('Waiting for Review')
    expect(fields).toContain('agent:claude-code')
    expect(fields).toContain('authui')
    expect(fields).not.toContain('Repo')
    expect(screen.getByText('čeká na Ownera')).toBeTruthy()
  })

  it('PR je odkaz ven a parent vede na detail rodiče', async () => {
    start('#/p/hub-app/item/hub-aaaaa')
    const pr = await screen.findByRole('link', { name: 'SuperEddie17/hub-app/pull/4' })
    expect(pr.getAttribute('href')).toBe('https://github.com/SuperEddie17/hub-app/pull/4')
    expect(pr.getAttribute('target')).toBe('_blank')
    const parent = screen.getByRole('link', { name: 'hub-sssss' })
    location.hash = parent.getAttribute('href')!
    expect(await screen.findByRole('heading', { name: 'Přehled práce', level: 2 })).toBeTruthy()
    expect(screen.getByText('Story')).toBeTruthy()
  })

  it('vykreslí sekce jako markdown bez skriptů', async () => {
    start('#/p/hub-app/item/hub-aaaaa')
    await screen.findByRole('heading', { name: 'Popis', level: 3 })
    expect(screen.getByText('token').tagName).toBe('STRONG')
    expect(document.querySelector('.markdown script')).toBeNull()
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined()
    expect(
      screen.getByRole('heading', { name: 'Implementation Plan' }).nextElementSibling!.textContent,
    ).toBe('Prázdné.')
  })

  it('neexistující položka ukáže chybu', async () => {
    start('#/p/hub-app/item/hub-zzzzz')
    expect((await screen.findByRole('alert')).textContent).toContain(
      'hub-zzzzz v projektu neexistuje',
    )
  })

  it('neexistující projekt ukáže chybu s cestou zpět', async () => {
    start('#/p/nic')
    expect((await screen.findByRole('alert')).textContent).toContain('Projekt nic v hubu není')
  })
})

describe('App – změna stavu', () => {
  const TASK = `---
id: hub-aaaaa
title: Přihlášení
status: review
priority: high
parent:
assignee: agent:claude-code
repo:
pr: https://github.com/SuperEddie17/hub-app/pull/4
blocked:
plan-approval: true
claimed-at: 2026-11-29T13:21:00Z
labels: [auth]
created: 2026-11-29
---
# Přihlášení

## Log
- 2026-11-29 agent:claude-code: Odevzdáno v PR.
`
  const PATH = 'projects/hub-app/tasks/hub-aaaaa.md'

  function start() {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
      [PATH]: TASK,
    }
    const writes: WriteCall[] = []
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app/item/hub-aaaaa')
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    return { files, writes }
  }

  async function panel() {
    return screen.findByRole('region', { name: 'Akce' })
  }

  it('nabídne jen povolené přechody', async () => {
    start()
    await panel()
    const group = screen.getByRole('group', { name: 'Změnit stav' })
    const buttons = [...group.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons).toEqual(['→ Testing', 'Rework → In Progress', 'Zrušit'])
  })

  it('posune stav jedním commitem a překreslí detail', async () => {
    const { files, writes } = start()
    await panel()
    fireEvent.input(screen.getByLabelText('Poznámka do Logu'), {
      target: { value: 'Zmergováno.' },
    })
    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({
      path: PATH,
      sha: fakeSha(TASK),
      message: 'hub-aaaaa: testing',
    })
    expect(files[PATH]).toContain('status: testing\n')
    expect(files[PATH]).toMatch(/- \d{4}-\d{2}-\d{2} me: testing: Zmergováno\.\n$/)
    await waitFor(() => expect(document.querySelector('.fields')!.textContent).toContain('Testing'))
    expect((screen.getByLabelText('Poznámka do Logu') as HTMLTextAreaElement).value).toBe('')
    // Další přechod už vychází z nové verze souboru.
    fireEvent.click(screen.getByRole('button', { name: '→ Done' }))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]!.sha).toBe(fakeSha(writes[0]!.content))
  })

  it('rework bez poznámky nic nezapíše', async () => {
    const { writes } = start()
    await panel()
    fireEvent.click(screen.getByRole('button', { name: 'Rework → In Progress' }))
    expect((await screen.findByRole('alert')).textContent).toContain('co je potřeba změnit')
    expect(writes).toEqual([])
  })

  it('při konfliktu nic nepřepíše, nabídne načtení a poznámka zůstane', async () => {
    const { files, writes } = start()
    await panel()
    // Někdo jiný mezitím soubor změnil (třeba agent připsal do Logu).
    const external = TASK + '- 2026-11-30 agent:claude-code: Ještě jedna oprava.\n'
    files[PATH] = external
    fireEvent.input(screen.getByLabelText('Poznámka do Logu'), { target: { value: 'Moje' } })
    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('nic jsem nepřepsal')
    expect(files[PATH]).toBe(external)
    expect(writes).toEqual([])
    expect((screen.getByLabelText('Poznámka do Logu') as HTMLTextAreaElement).value).toBe('Moje')

    fireEvent.click(screen.getByRole('button', { name: 'Načíst znovu' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByText(/Ještě jedna oprava/)).toBeTruthy()
    expect((screen.getByLabelText('Poznámka do Logu') as HTMLTextAreaElement).value).toBe('Moje')

    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(external))
    expect(files[PATH]).toContain('Ještě jedna oprava.\n- ')
    expect(files[PATH]).toMatch(/me: testing: Moje\n$/)
  })
})

describe('App – Log a blokace', () => {
  const PATH = 'projects/hub-app/tasks/hub-aaaaa.md'
  const task = (blocked: string, status = 'in-progress') => `---
id: hub-aaaaa
title: Přihlášení
status: ${status}
assignee: agent:claude-code
blocked: ${blocked}
---
# Přihlášení

## Log
- 2026-11-29 agent:claude-code: Plán zapsán.
`

  function start(content: string) {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
      [PATH]: content,
    }
    const writes: WriteCall[] = []
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app/item/hub-aaaaa')
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    return { files, writes }
  }

  const note = (value: string) =>
    fireEvent.input(screen.getByLabelText('Poznámka do Logu'), { target: { value } })

  it('připíše záznam na konec Logu jedním commitem', async () => {
    const before = task('')
    const { files, writes } = start(before)
    await screen.findByRole('region', { name: 'Akce' })
    note('Prosím i dark mode.')
    fireEvent.click(screen.getByRole('button', { name: 'Připsat do Logu' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-aaaaa: zápis do Logu')
    expect(files[PATH]).toMatch(
      new RegExp(
        `^${before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}- \\d{4}-\\d{2}-\\d{2} me: Prosím i dark mode\\.\\n$`,
      ),
    )
    expect(await screen.findByText(/me: Prosím i dark mode/)).toBeTruthy()
  })

  it('prázdný záznam nezapíše', async () => {
    const { writes } = start(task(''))
    await screen.findByRole('region', { name: 'Akce' })
    fireEvent.click(screen.getByRole('button', { name: 'Připsat do Logu' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Logu')
    expect(writes).toEqual([])
  })

  it('zablokuje s důvodem a jedním klikem odblokuje', async () => {
    const { files, writes } = start(task(''))
    await screen.findByRole('region', { name: 'Akce' })
    note('Chybí přístup k CI')
    fireEvent.click(screen.getByRole('button', { name: 'Zablokovat' }))
    await screen.findByRole('button', { name: 'Odblokovat' })
    expect(parseItem(files[PATH]!).fields.blocked).toBe('Chybí přístup k CI')
    expect(
      screen.getByText('Chybí přístup k CI', { selector: '.detail-blocked *, .detail-blocked' }),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Odblokovat' }))
    await screen.findByRole('button', { name: 'Zablokovat' })
    expect(parseItem(files[PATH]!).fields.blocked).toBe('')
    expect(writes.map((w) => w.message)).toEqual(['hub-aaaaa: blocked', 'hub-aaaaa: odblokováno'])
    expect(files[PATH]).toMatch(/me: blocked: Chybí přístup k CI\n- [\d-]+ me: odblokováno\n$/)
  })

  it('čekání na schválení plánu nabídne „Schválit plán“', async () => {
    const { files, writes } = start(task('čeká na schválení Implementation Planu'))
    fireEvent.click(await screen.findByRole('button', { name: 'Schválit plán' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-aaaaa: plán schválen')
    expect(parseItem(files[PATH]!).fields.blocked).toBe('')
    expect(files[PATH]).toMatch(/me: Implementation Plan schválen\n$/)
  })

  it('u hotové položky jde psát do Logu, i když nemá další stav', async () => {
    start(task('', 'done'))
    await screen.findByRole('region', { name: 'Akce' })
    expect(screen.queryByRole('group', { name: 'Změnit stav' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Připsat do Logu' })).toBeTruthy()
  })
})
