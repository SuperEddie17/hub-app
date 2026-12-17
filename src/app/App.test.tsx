import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { GitHubError, type GitHubClient } from '../lib/github'
import { fillTemplate } from '../lib/create'
import { getSection, parseItem, setSection } from '../lib/item'
import { App } from './App'
import type { CreateClient } from './auth'
import { PROJECT_KEY, STORAGE_KEY } from './session'
import {
  DEFAULT_FILES,
  REPO,
  fakeClients,
  fakeSha,
  fakeHubClient,
  type HubFiles,
  type WriteCall,
} from './test-utils'
import templateTask from '../lib/__fixtures__/template-task.md?raw'
import templateStory from '../lib/__fixtures__/template-story.md?raw'
import templateEpic from '../lib/__fixtures__/template-epic.md?raw'
import templateProject from '../lib/__fixtures__/template-project.md?raw'
import templateRoadmap from '../lib/__fixtures__/template-roadmap.md?raw'
import realTask from '../lib/__fixtures__/real-task.md?raw'
import realStory from '../lib/__fixtures__/real-story.md?raw'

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

describe('App – nový projekt', () => {
  function start(extra: HubFiles = {}, override?: (client: GitHubClient) => void) {
    const files: HubFiles = {
      ...DEFAULT_FILES,
      'templates/PROJECT.md': templateProject,
      'templates/ROADMAP.md': templateRoadmap,
      ...extra,
    }
    const writes: WriteCall[] = []
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    const createClient: CreateClient = () => {
      const client = fakeHubClient(files, REPO, writes)
      override?.(client)
      return client
    }
    render(<App createClient={createClient} />)
    return { files, writes }
  }

  async function openForm() {
    fireEvent.click(await screen.findByRole('link', { name: 'Nový projekt' }))
    await screen.findByRole('heading', { name: 'Nový projekt' })
  }

  function fill(values: { title?: string; key?: string; repo?: string }) {
    if (values.title !== undefined)
      fireEvent.input(screen.getByLabelText('Název'), { target: { value: values.title } })
    if (values.key !== undefined)
      fireEvent.input(screen.getByLabelText('Klíč'), { target: { value: values.key } })
    if (values.repo !== undefined)
      fireEvent.input(screen.getByLabelText(/Repo/), { target: { value: values.repo } })
  }

  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Založit projekt' }))

  it('z výběru projektů otevře formulář s vlastní URL', async () => {
    start()
    await openForm()
    expect(location.hash).toBe('#/new-project')
    for (const label of ['Název', 'Klíč', /Repo/]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe('')
    }
    expect(screen.getByText('(nepovinné)')).toBeTruthy()
  })

  it('ukazuje složku, která z názvu vznikne', async () => {
    start()
    await openForm()
    fill({ title: 'Domácí účetnictví' })
    expect(screen.getByText('projects/domaci-ucetnictvi/')).toBeTruthy()
  })

  it('chybný vstup odmítne s vysvětlením u polí a nic nezapíše', async () => {
    const { writes } = start()
    await openForm()
    fill({ title: 'Hub app', key: 'Web-1', repo: 'jen-repo' })
    submit()
    const title = screen.getByLabelText('Název')
    expect(title.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(title)
    const describedBy = (id: string) =>
      screen
        .getByLabelText(id === 'repo' ? /Repo/ : id === 'key' ? 'Klíč' : 'Název')
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((ref) => document.getElementById(ref)?.textContent)
        .join(' ')
    expect(describedBy('title')).toContain('Složka projects/hub-app/ už v hubu je')
    expect(describedBy('key')).toContain('malá písmena')
    expect(describedBy('repo')).toContain('owner/repo')
    expect(writes).toEqual([])

    fill({ key: 'hub' })
    expect(screen.getByLabelText('Klíč').getAttribute('aria-invalid')).toBeNull()
    submit()
    expect(describedBy('key')).toContain('Klíč hub už má projekt „Hub App“.')
    expect(writes).toEqual([])
  })

  it('založí projekt jedním commitem a otevře jeho prázdnou nástěnku', async () => {
    const { files, writes } = start()
    await openForm()
    fill({ title: 'Web', key: 'web', repo: 'supereddie17/web' })
    submit()
    expect(await screen.findByRole('heading', { name: 'Web' })).toBeTruthy()
    expect(location.hash).toBe('#/p/web')
    expect(writes).toHaveLength(2)
    expect(new Set(writes.map((w) => w.message))).toEqual(new Set(['web: založení projektu']))
    expect(parseItem(files['projects/web/PROJECT.md']!).fields).toEqual({
      key: 'web',
      title: 'Web',
      status: 'active',
      repo: 'supereddie17/web',
    })
    expect(files['projects/web/ROADMAP.md']).toContain('# Roadmap: Web')

    // Prázdná nástěnka: sloupce bez karet.
    const board = await screen.findByRole('list', { name: 'Nástěnka' })
    expect(board.querySelectorAll('.column').length).toBeGreaterThan(0)
    expect([...board.querySelectorAll('.column-count')].map((c) => c.textContent)).toEqual(
      [...board.querySelectorAll('.column-count')].map(() => '0'),
    )
    await waitFor(() => expect(localStorage.getItem(PROJECT_KEY)).toBe('web'))

    // Nový projekt je ve výběru projektů.
    fireEvent.click(screen.getByRole('link', { name: '← Projekty' }))
    const list = await screen.findByRole('list', { name: 'Projekty' })
    expect(within(list).getByRole('button', { name: /Web/ })).toBeTruthy()
  })

  it('otevře nástěnku, i když GitHub nový projekt ještě nevrací', async () => {
    start({}, (client) => {
      const realList = client.listDir.bind(client)
      ;(client as { listDir: GitHubClient['listDir'] }).listDir = async (path) => {
        const entries = await realList(path)
        return path === 'projects' ? entries.filter((e) => e.name !== 'web') : entries
      }
    })
    await openForm()
    fill({ title: 'Web', key: 'web' })
    submit()
    expect(await screen.findByRole('heading', { name: 'Web' })).toBeTruthy()
    expect(screen.queryByText(/v hubu není/)).toBeNull()
  })

  it('při ukládání ukazuje stav a zamkne formulář', async () => {
    let release: (() => void) | null = null
    start({}, (client) => {
      const real = client.writeFiles.bind(client)
      ;(client as { writeFiles: GitHubClient['writeFiles'] }).writeFiles = async (...args) => {
        await new Promise<void>((resolve) => (release = resolve))
        return real(...args)
      }
    })
    await openForm()
    fill({ title: 'Web', key: 'web' })
    submit()
    const button = await screen.findByRole('button', { name: 'Zakládám…' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText('Název') as HTMLInputElement).disabled).toBe(true)
    await waitFor(() => expect(release).not.toBeNull())
    release!()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zakládám…' })).toBeNull())
  })

  it('chybu zápisu ukáže a nechá vyplněný formulář', async () => {
    start({}, (client) => {
      ;(client as { writeFiles: GitHubClient['writeFiles'] }).writeFiles = async () => {
        throw new GitHubError('forbidden', 403)
      }
    })
    await openForm()
    fill({ title: 'Web', key: 'web' })
    submit()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Projekt se nepodařilo založit.')
    expect(alert.textContent).toContain('Token nemá k této akci oprávnění.')
    expect((screen.getByLabelText('Název') as HTMLInputElement).value).toBe('Web')
    expect(
      (screen.getByRole('button', { name: 'Založit projekt' }) as HTMLButtonElement).disabled,
    ).toBe(false)
  })

  it('klíč obsazený mezitím v hubu ukáže u pole', async () => {
    const { files, writes } = start()
    await openForm()
    files['projects/jiny/PROJECT.md'] = '---\nkey: web\ntitle: Jiný\nstatus: active\n---\n'
    fill({ title: 'Web', key: 'web' })
    submit()
    await waitFor(() =>
      expect(screen.getByLabelText('Klíč').getAttribute('aria-invalid')).toBe('true'),
    )
    expect(screen.getByText('Klíč web už má projekt „Jiný“.')).toBeTruthy()
    expect(writes).toEqual([])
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

describe('App – přesun karty z nabídky', () => {
  const READY = '\n# T\n\n## Popis\nText.\n\n## Acceptance Criteria\n- [ ] Bod\n\n## Log\n- x\n'
  const make = (): HubFiles => ({
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/tasks/hub-aaaaa.md': `---\nid: hub-aaaaa\ntitle: Rozpracované\nstatus: in-progress\nassignee: agent:claude-code\nclaimed-at: 2026-11-29T10:00:00Z\n---${READY}`,
    'projects/hub-app/tasks/hub-bbbbb.md': `---\nid: hub-bbbbb\ntitle: Čeká\nstatus: todo\nassignee:\n---${READY}`,
    'projects/hub-app/tasks/hub-ccccc.md': `---\nid: hub-ccccc\ntitle: Odevzdané\nstatus: review\nassignee: agent:claude-code\npr: https://github.com/x/y/pull/1\n---${READY}`,
    'projects/hub-app/tasks/hub-ddddd.md': `---\nid: hub-ddddd\ntitle: Nápad\nstatus: refinement\n---\n# T\n\n## Log\n- x\n`,
  })

  async function open(files: HubFiles, writes: WriteCall[]) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    localStorage.setItem(PROJECT_KEY, 'hub-app')
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    await screen.findByRole('list', { name: 'Nástěnka' })
  }
  const column = (name: string) => screen.getByRole('listitem', { name })
  const menu = (id: string) => screen.getByLabelText(`Přesunout kartu ${id} do`)
  const move = (id: string, to: string) => fireEvent.change(menu(id), { target: { value: to } })

  it('nabídne jen přechody povolené workflow', async () => {
    await open(make(), [])
    const options = (id: string) =>
      [...menu(id).querySelectorAll('option')].map((o) => o.getAttribute('value'))
    expect(options('hub-bbbbb')).toEqual(['', 'in-progress', 'cancelled'])
    // Task s PR jde z review do testing, ne rovnou do done.
    expect(options('hub-ccccc')).toEqual(['', 'testing', 'in-progress', 'cancelled'])
  })

  it('přesune kartu hned a zapíše jeden commit se stavem a Logem', async () => {
    const files = make()
    const writes: WriteCall[] = []
    await open(files, writes)
    move('hub-bbbbb', 'in-progress')
    expect(column('In Progress').textContent).toContain('Čeká')
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-bbbbb: in-progress')
    expect(files['projects/hub-app/tasks/hub-bbbbb.md']).toContain('status: in-progress')
    expect(files['projects/hub-app/tasks/hub-bbbbb.md']).toContain('me: in-progress')
  })

  it('uvolnění Claimu smaže assignee a claimed-at', async () => {
    const files = make()
    const writes: WriteCall[] = []
    await open(files, writes)
    move('hub-aaaaa', 'todo')
    await waitFor(() => expect(writes).toHaveLength(1))
    const text = files['projects/hub-app/tasks/hub-aaaaa.md']!
    expect(text).toContain('status: todo')
    expect(text).not.toMatch(/assignee: agent/)
    expect(text).not.toMatch(/claimed-at: 2026/)
    expect(column('ToDo').textContent).toContain('Rozpracované')
  })

  it('zrušení vyžádá poznámku a bez ní nic nezapíše', async () => {
    const writes: WriteCall[] = []
    await open(make(), writes)
    move('hub-bbbbb', 'cancelled')
    const dialog = await screen.findByRole('form', { name: 'Přesun karty' })
    fireEvent.click(within(dialog).getByRole('button', { name: /Přesunout do Cancelled/ }))
    expect(dialog.textContent).toContain('důvod zrušení')
    expect(writes).toHaveLength(0)
    fireEvent.input(within(dialog).getByLabelText('Poznámka do Logu'), {
      target: { value: 'Už nepotřeba' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: /Přesunout do Cancelled/ }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.content).toContain('me: cancelled: Už nepotřeba')
  })

  it('posun nepřipravené položky do ToDo upozorní a jde potvrdit', async () => {
    const writes: WriteCall[] = []
    await open(make(), writes)
    move('hub-ddddd', 'todo')
    const dialog = await screen.findByRole('form', { name: 'Přesun karty' })
    expect(dialog.textContent).toContain('nemá vyplněné')
    expect(writes).toHaveLength(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Přesto přesunout do ToDo' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-ddddd: todo')
  })

  it('když položku mezitím změnil někdo jiný, vrátí kartu a nic nepřepíše', async () => {
    const files = make()
    const writes: WriteCall[] = []
    await open(files, writes)
    files['projects/hub-app/tasks/hub-bbbbb.md'] = files[
      'projects/hub-app/tasks/hub-bbbbb.md'
    ]!.replace('status: todo', 'status: in-progress\nassignee: agent:claude-code')
    move('hub-bbbbb', 'in-progress')
    const alert = await screen.findByText(/Stav se mezitím změnil/)
    expect(alert).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Načíst znovu' })).toBeTruthy()
    expect(writes).toHaveLength(0)
    expect(column('ToDo').textContent).toContain('Čeká')
  })
})

describe('App – zaseklé Claimy', () => {
  const HOUR = 60 * 60 * 1000
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString()
  const task = (id: string, status: string, assignee: string) =>
    `---\nid: ${id}\ntitle: Task ${id}\nstatus: ${status}\npriority: medium\nassignee: ${assignee}\nblocked:\n---\n# Task ${id}\n`
  const path = (id: string) => `projects/hub-app/tasks/${id}.md`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    [path('hub-stale')]: task('hub-stale', 'in-progress', 'agent:claude-code'),
    [path('hub-fresh')]: task('hub-fresh', 'in-progress', 'agent:claude-code'),
    [path('hub-owner')]: task('hub-owner', 'in-progress', 'me'),
    [path('hub-revie')]: task('hub-revie', 'review', 'agent:claude-code'),
  }
  const DATES = {
    [path('hub-stale')]: ago(26.5),
    [path('hub-fresh')]: ago(2),
    [path('hub-owner')]: ago(80),
    [path('hub-revie')]: ago(80),
  }

  function start(hash = '') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    localStorage.setItem(PROJECT_KEY, 'hub-app')
    if (hash) history.replaceState(null, '', hash)
    render(<App createClient={fakeClients(REPO, { ...FILES }, [], { ...DATES }).createClient} />)
  }

  const card = (id: string) => document.querySelector(`[data-id="${id}"]`)!

  it('na nástěnce označí jen zaseklý Claim agenta i s dobou nečinnosti', async () => {
    start()
    await screen.findByRole('list', { name: 'Nástěnka' })
    await waitFor(() => expect(card('hub-stale').className).toContain('card-stale'))
    expect(card('hub-stale').textContent).toContain('Zaseklý Claim · bez aktivity 26 h')
    for (const id of ['hub-fresh', 'hub-owner', 'hub-revie']) {
      expect(card(id).className).not.toContain('card-stale')
      expect(card(id).textContent).not.toContain('Zaseklý Claim')
    }
  })

  it('v detailu ukáže varování s dobou nečinnosti', async () => {
    start('/#/p/hub-app/item/hub-stale')
    const warning = await screen.findByText(/Zaseklý Claim:/)
    expect(warning.closest('p')!.textContent).toContain('agent:claude-code bez aktivity 26 h')
    expect(screen.getByRole('button', { name: 'Uvolnit Claim → ToDo' })).toBeTruthy()
  })

  it.each(['hub-fresh', 'hub-owner'])('v detailu %s nic neukáže', async (id) => {
    start(`/#/p/hub-app/item/${id}`)
    await screen.findByRole('region', { name: 'Akce' })
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText(/Zaseklý Claim/)).toBeNull()
  })

  it('po uvolnění Claimu varování zmizí', async () => {
    start('/#/p/hub-app/item/hub-stale')
    await screen.findByText(/Zaseklý Claim:/)
    fireEvent.click(screen.getByRole('button', { name: 'Uvolnit Claim → ToDo' }))
    await waitFor(() => expect(screen.queryByText(/Zaseklý Claim/)).toBeNull())
  })
})

describe('App – Epicy a Story na nástěnce a v detailu', () => {
  const fm = (id: string, fields: string) => `---\nid: ${id}\n${fields}\n---\n`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/epics/hub-eeeee.md': fm('hub-eeeee', 'title: Hierarchie\nstatus: todo'),
    'projects/hub-app/stories/hub-sssss.md': fm(
      'hub-sssss',
      'title: Procházení\nstatus: todo\nparent: hub-eeeee',
    ),
    'projects/hub-app/stories/hub-ooooo.md': fm('hub-ooooo', 'title: Volná story\nstatus: todo'),
    'projects/hub-app/tasks/hub-t0001.md': fm(
      'hub-t0001',
      'title: Strom\nstatus: done\nparent: hub-sssss',
    ),
    'projects/hub-app/tasks/hub-t0002.md': fm(
      'hub-t0002',
      'title: Karta\nstatus: todo\nparent: hub-sssss',
    ),
    'projects/hub-app/tasks/hub-t0003.md': fm(
      'hub-t0003',
      'title: Přímo v Epicu\nstatus: todo\nparent: hub-eeeee',
    ),
    'projects/hub-app/tasks/hub-t0004.md': fm('hub-t0004', 'title: Bez rodiče\nstatus: todo'),
    'projects/hub-app/tasks/hub-t0005.md': fm(
      'hub-t0005',
      'title: Ztracený\nstatus: todo\nparent: hub-nikde',
    ),
    'projects/hub-app/tasks/hub-t0006.md': fm(
      'hub-t0006',
      'title: Zrušený\nstatus: cancelled\nparent: hub-sssss',
    ),
  }

  function start(hash: string, writes: WriteCall[] = []) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, { ...FILES }, writes).createClient} />)
  }

  const card = (id: string) => document.querySelector(`[data-id="${id}"]`)
  const shown = () =>
    [...document.querySelectorAll('.card-task')].map((c) => c.getAttribute('data-id')).sort()

  it('karta ukazuje Epic a přímého rodiče v jednom řádku, neplatný rodič je označený', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    // Seskupení podle Story je ve výchozím stavu zapnuté, Story nese hlavička skupiny.
    expect(card('hub-t0002')!.querySelector('.card-parent')!.textContent).toBe('Epic: Hierarchie')
    fireEvent.click(screen.getByLabelText('Seskupit podle Story'))
    const underStory = card('hub-t0002')!.querySelectorAll('.card-parent')
    expect(underStory).toHaveLength(1)
    expect(underStory[0]!.textContent).toBe('Epic: Hierarchie· Story Procházení')
    expect(card('hub-t0003')!.querySelector('.card-parent')!.textContent).toBe('Epic: Hierarchie')
    expect(card('hub-t0004')!.querySelector('.card-parent')).toBeNull()
    const lost = card('hub-t0005')!.querySelector('.card-parent')!
    expect(lost.className).toContain('card-parent-invalid')
    expect(lost.textContent).toContain('hub-nikde')
  })

  describe('seskupení podle Story', () => {
    const groups = (column: string) =>
      [...document.querySelectorAll(`[data-status="${column}"] .story-group`)].map((g) => ({
        story: g.getAttribute('data-story'),
        head: g.querySelector('.story-group-head')!.textContent,
        cards: [...g.querySelectorAll('.card-task')].map((c) => c.getAttribute('data-id')),
      }))
    const loose = (column: string) =>
      [
        ...document.querySelectorAll(
          `[data-status="${column}"] .cards:not(.story-group-cards) > .card-task`,
        ),
      ].map((c) => c.getAttribute('data-id'))

    it('Tasky Story jsou pod její hlavičkou, ostatní karty mimo skupinu', async () => {
      start('#/p/hub-app')
      await screen.findByRole('list', { name: 'Nástěnka' })
      expect(groups('todo')).toEqual([
        { story: 'hub-sssss', head: 'StoryToDoProcházení', cards: ['hub-t0002'] },
      ])
      expect(loose('todo')).toEqual(['hub-t0003', 'hub-t0004', 'hub-t0005'])
      const head = document.querySelector('[data-story="hub-sssss"] .story-group-head')!
      expect(head.getAttribute('href')).toBe('#/p/hub-app/item/hub-sssss')
    })

    it('hlavička Story se zopakuje v každém sloupci, kde má Story task', async () => {
      start('#/p/hub-app')
      await screen.findByRole('list', { name: 'Nástěnka' })
      expect(groups('done').map((g) => [g.story, g.cards])).toEqual([['hub-sssss', ['hub-t0001']]])
      expect(groups('todo').map((g) => g.story)).toEqual(['hub-sssss'])
      fireEvent.click(screen.getByLabelText('Zobrazit zrušené'))
      await waitFor(() =>
        expect(groups('cancelled').map((g) => [g.story, g.cards])).toEqual([
          ['hub-sssss', ['hub-t0006']],
        ]),
      )
    })

    it('počet ve sloupci je počet tasků, ne hlaviček', async () => {
      start('#/p/hub-app')
      await screen.findByRole('list', { name: 'Nástěnka' })
      const count = (status: string) =>
        document.querySelector(`[data-status="${status}"] .column-count`)!.textContent
      expect(count('todo')).toBe('4')
      expect(count('done')).toBe('1')
    })

    it('přepínač vypne seskupení a vrátí plochý seznam s řádkem Story na kartě', async () => {
      start('#/p/hub-app')
      await screen.findByRole('list', { name: 'Nástěnka' })
      const toggle = screen.getByLabelText('Seskupit podle Story') as HTMLInputElement
      expect(toggle.checked).toBe(true)
      fireEvent.click(toggle)
      await waitFor(() => expect(document.querySelector('.story-group')).toBeNull())
      expect(loose('todo')).toEqual(['hub-t0002', 'hub-t0003', 'hub-t0004', 'hub-t0005'])
    })

    it('funguje s filtrem Story i se zobrazenými kartami Story', async () => {
      start('#/p/hub-app?parent=hub-sssss')
      await screen.findByRole('list', { name: 'Nástěnka' })
      await waitFor(() => expect(shown()).toEqual(['hub-t0001', 'hub-t0002']))
      expect(groups('todo')).toHaveLength(1)
      location.hash = '#/p/hub-app'
      await waitFor(() => expect(shown()).toHaveLength(5))
      fireEvent.click(screen.getByLabelText('Zobrazit Epicy a Story'))
      await waitFor(() => expect(card('hub-sssss')).not.toBeNull())
      // Karta Story zůstává mimo skupinu, skupina drží jen její Tasky.
      expect(loose('todo')).toContain('hub-sssss')
      expect(groups('todo')[0]!.cards).toEqual(['hub-t0002'])
    })
  })

  it('filtr Epicem ukáže i Tasky jeho Story, zapíše se do URL a jde zrušit', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    const select = screen.getByLabelText('Filtr podle Epicu nebo Story') as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Všechny Epicy a Story',
      'Bez Epicu a Story',
      'Epic: Hierarchie',
      '\u00a0\u00a0\u00a0└ Story: Procházení',
      'Story: Volná story',
    ])
    fireEvent.change(select, { target: { value: 'hub-eeeee' } })
    await waitFor(() => expect(location.hash).toBe('#/p/hub-app?parent=hub-eeeee'))
    await waitFor(() => expect(shown()).toEqual(['hub-t0001', 'hub-t0002', 'hub-t0003']))
    expect(screen.getByText(/^Jen Epic/).textContent).toBe('Jen Epic Hierarchie')
    location.hash = screen.getByRole('link', { name: 'Zrušit filtr' }).getAttribute('href')!
    await waitFor(() => expect(shown()).toHaveLength(5))
    expect(screen.queryByRole('link', { name: 'Zrušit filtr' })).toBeNull()
  })

  it('Epicy a Story jdou přepínačem přidat na nástěnku podle jejich stavu', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    expect(shown()).not.toContain('hub-eeeee')
    fireEvent.click(screen.getByLabelText('Zobrazit Epicy a Story'))
    expect(shown()).toEqual([
      'hub-eeeee',
      'hub-ooooo',
      'hub-sssss',
      'hub-t0001',
      'hub-t0002',
      'hub-t0003',
      'hub-t0004',
      'hub-t0005',
    ])
    const todo = screen.getByRole('listitem', { name: 'ToDo' })
    expect(todo.querySelector('[data-id="hub-eeeee"] .badge')!.textContent).toBe('Epic')
    expect(todo.querySelector('[data-id="hub-sssss"] .badge')!.textContent).toBe('Story')
    expect(card('hub-t0004')!.querySelector('.badge')).toBeNull()
    expect(card('hub-eeeee')!.className).toContain('card-epic')
    expect(card('hub-eeeee')!.querySelector('a')!.getAttribute('href')).toBe(
      '#/p/hub-app/item/hub-eeeee',
    )
    expect(todo.querySelector('.column-count')!.textContent).toBe(
      String(todo.querySelectorAll('.card-task').length),
    )
  })

  it('filtr Epicem s přepínačem ukáže i jeho Story', async () => {
    start('#/p/hub-app?parent=hub-eeeee')
    await screen.findByRole('list', { name: 'Nástěnka' })
    fireEvent.click(screen.getByLabelText('Zobrazit Epicy a Story'))
    expect(shown()).toEqual(['hub-sssss', 'hub-t0001', 'hub-t0002', 'hub-t0003'])
  })

  it('filtr „Bez Epicu a Story“ ukáže jen položky bez rodiče a jde zrušit', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    const select = screen.getByLabelText('Filtr podle Epicu nebo Story') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'none' } })
    await waitFor(() => expect(location.hash).toBe('#/p/hub-app?parent=none'))
    await waitFor(() => expect(shown()).toEqual(['hub-t0004', 'hub-t0005']))
    expect(screen.getByText('Jen položky bez Epicu a Story')).toBeTruthy()
    expect(select.value).toBe('none')
    fireEvent.click(screen.getByLabelText('Zobrazit Epicy a Story'))
    expect(shown()).toEqual(['hub-eeeee', 'hub-ooooo', 'hub-t0004', 'hub-t0005'])
    location.hash = screen.getByRole('link', { name: 'Zrušit filtr' }).getAttribute('href')!
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Zrušit filtr' })).toBeNull())
  })

  it('filtr Story z URL ukáže jen její Tasky', async () => {
    start('#/p/hub-app?parent=hub-sssss')
    await screen.findByRole('list', { name: 'Nástěnka' })
    expect(shown()).toEqual(['hub-t0001', 'hub-t0002'])
    fireEvent.click(screen.getByLabelText('Zobrazit zrušené'))
    expect(shown()).toEqual(['hub-t0001', 'hub-t0002', 'hub-t0006'])
    const select = screen.getByLabelText('Filtr podle Epicu nebo Story') as HTMLSelectElement
    expect(select.value).toBe('hub-sssss')
  })

  it('neznámé ID ve filtru varuje a nabídne zrušení', async () => {
    start('#/p/hub-app?parent=hub-t0004')
    await screen.findByRole('list', { name: 'Nástěnka' })
    expect(screen.getByRole('alert').textContent).toContain('hub-t0004')
    expect(shown()).toEqual([])
    expect(screen.getByRole('link', { name: 'Zrušit filtr' }).getAttribute('href')).toBe(
      '#/p/hub-app',
    )
  })

  it('nápad zachycený s aktivním filtrem dostane rodiče a zůstane vidět', async () => {
    const writes: WriteCall[] = []
    const files = {
      ...FILES,
      'templates/task.md': templateTask,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app?parent=hub-sssss')
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    const field = (await screen.findByLabelText('Nový nápad')) as HTMLInputElement
    fireEvent.input(field, { target: { value: 'Další nápad' } })
    fireEvent.submit(field.form!)
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(parseItem(writes[0]!.content).fields.parent).toBe('hub-sssss')
    await waitFor(() => expect(shown()).toHaveLength(3))
  })

  it('detail Epicu ukáže Story a přímé Tasky s postupem a odkazy', async () => {
    start('#/p/hub-app/item/hub-eeeee')
    const section = await screen.findByRole('region', { name: 'Děti' })
    await waitFor(() => expect(section.querySelectorAll('.child')).toHaveLength(2))
    const links = [...section.querySelectorAll('.child-link')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#/p/hub-app/item/hub-sssss',
      '#/p/hub-app/item/hub-t0003',
    ])
    expect(links[0]!.textContent).toContain('Procházení')
    expect(links[0]!.textContent).toContain('1/2')
    expect(section.querySelector('.detail-section-head')!.textContent).toContain('0/2 hotovo')
    expect(screen.getByRole('link', { name: 'Na nástěnce' }).getAttribute('href')).toBe(
      '#/p/hub-app?parent=hub-eeeee',
    )
  })

  it('detail Story ukáže její Tasky, zrušené do postupu nepočítá', async () => {
    start('#/p/hub-app/item/hub-sssss')
    const section = await screen.findByRole('region', { name: 'Děti' })
    await waitFor(() => expect(section.querySelectorAll('.child')).toHaveLength(3))
    expect(section.textContent).toContain('1/2 hotovo')
    const progress = screen.getByRole('progressbar', { name: 'Hotové děti' })
    expect(progress.getAttribute('aria-valuenow')).toBe('1')
    expect(progress.getAttribute('aria-valuemax')).toBe('2')
  })

  it('detail Epicu ukáže strom: Story s odsazenými Tasky a přímé Tasky', async () => {
    start('#/p/hub-app/item/hub-eeeee')
    const section = await screen.findByRole('region', { name: 'Strom' })
    await waitFor(() =>
      expect(section.querySelectorAll('.item-tree-node').length).toBeGreaterThan(2),
    )
    const nested = section.querySelector('.item-tree-nested')!
    expect(nested.closest('[data-kind="story"]')!.querySelector('code')!.textContent).toBe(
      'hub-sssss',
    )
    const hrefs = (el: Element) =>
      [...el.querySelectorAll('.item-tree-link')].map((a) => a.getAttribute('href'))
    expect(hrefs(section)).toContain('#/p/hub-app/item/hub-t0003')
    expect(hrefs(nested).length).toBe(2)
    expect(section.textContent).toContain('1/2')
  })

  it('Story ve stromu jde sbalit a rozbalit', async () => {
    start('#/p/hub-app/item/hub-eeeee')
    const section = await screen.findByRole('region', { name: 'Strom' })
    const toggle = await within(section).findByRole('button', { name: 'Sbalit hub-sssss' })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(toggle)
    expect(section.querySelector('.item-tree-nested')).toBeNull()
    fireEvent.click(within(section).getByRole('button', { name: 'Rozbalit hub-sssss' }))
    expect(section.querySelector('.item-tree-nested')).not.toBeNull()
  })

  it('detail Story ukáže strom svých Tasků bez zrušených', async () => {
    start('#/p/hub-app/item/hub-sssss')
    const section = await screen.findByRole('region', { name: 'Strom' })
    await waitFor(() => expect(section.querySelectorAll('.item-tree-node')).toHaveLength(2))
    expect(section.querySelector('[data-status="cancelled"]')).toBeNull()
  })

  it('zrušené položky ve stromu jsou skryté, přepínač je ukáže odlišené bez vlivu na postup', async () => {
    start('#/p/hub-app/item/hub-sssss')
    const section = await screen.findByRole('region', { name: 'Strom' })
    await waitFor(() => expect(section.querySelectorAll('.item-tree-node')).toHaveLength(2))
    fireEvent.click(within(section).getByLabelText('Zobrazit zrušené'))
    const cancelled = section.querySelector('[data-status="cancelled"]')
    expect(cancelled).not.toBeNull()
    expect(section.querySelectorAll('.item-tree-node')).toHaveLength(3)
    cleanup()
    start('#/p/hub-app/item/hub-eeeee')
    const epic = await screen.findByRole('region', { name: 'Strom' })
    await waitFor(() => expect(epic.textContent).toContain('1/2'))
    fireEvent.click(within(epic).getByLabelText('Zobrazit zrušené'))
    expect(epic.textContent).toContain('1/2')
  })

  it('chyba načtení stromu ukáže zprávu a Zkusit znovu, detail zůstane funkční', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app/item/hub-eeeee')
    const base = fakeClients(REPO, { ...FILES })
    let failing = true
    const createClient: typeof base.createClient = (session) => {
      const client = base.createClient(session)
      const listDir = client.listDir.bind(client)
      client.listDir = async (path: string) => {
        if (failing && path.endsWith('/tasks')) throw new Error('síť spadla')
        return listDir(path)
      }
      return client
    }
    render(<App createClient={createClient} />)
    const section = await screen.findByRole('region', { name: 'Strom' })
    expect((await within(section).findByRole('alert')).textContent).toContain('síť spadla')
    expect(screen.getByRole('heading', { name: 'Hierarchie', level: 2 })).toBeTruthy()
    failing = false
    fireEvent.click(within(section).getByRole('button', { name: 'Zkusit znovu' }))
    await waitFor(() =>
      expect(section.querySelectorAll('.item-tree-node').length).toBeGreaterThan(0),
    )
  })

  it('prázdný strom to řekne, detail Tasku strom nemá', async () => {
    start('#/p/hub-app/item/hub-ooooo')
    const section = await screen.findByRole('region', { name: 'Strom' })
    expect(await within(section).findByText(/Strom je prázdný/)).toBeTruthy()
    cleanup()
    start('#/p/hub-app/item/hub-t0002')
    await screen.findByRole('heading', { name: 'Karta', level: 2 })
    expect(screen.queryByRole('region', { name: 'Strom' })).toBeNull()
  })

  it('Story bez dětí to řekne a detail Tasku děti nemá', async () => {
    start('#/p/hub-app/item/hub-ooooo')
    const section = await screen.findByRole('region', { name: 'Děti' })
    expect(await within(section).findByText('Zatím žádné.')).toBeTruthy()
    cleanup()
    start('#/p/hub-app/item/hub-t0002')
    await screen.findByRole('heading', { name: 'Karta', level: 2 })
    expect(screen.queryByRole('region', { name: 'Děti' })).toBeNull()
  })
})

describe('App – hierarchie projektu', () => {
  const fm = (id: string, fields: string) => `---\nid: ${id}\n${fields}\n---\n`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/epics/hub-eeeee.md': fm(
      'hub-eeeee',
      'title: Hierarchie\nstatus: todo\npriority: high',
    ),
    'projects/hub-app/epics/hub-edone.md': fm('hub-edone', 'title: Starý epic\nstatus: done'),
    'projects/hub-app/stories/hub-sssss.md': fm(
      'hub-sssss',
      'title: Procházení\nstatus: todo\nparent: hub-eeeee',
    ),
    'projects/hub-app/tasks/hub-t0001.md': fm(
      'hub-t0001',
      'title: Strom\nstatus: done\nparent: hub-sssss',
    ),
    'projects/hub-app/tasks/hub-t0002.md': fm(
      'hub-t0002',
      'title: Karta\nstatus: in-progress\nparent: hub-sssss\nassignee: agent:claude-code\nblocked: čeká na API',
    ),
    'projects/hub-app/tasks/hub-t0003.md': fm(
      'hub-t0003',
      'title: Přímo v Epicu\nstatus: todo\nparent: hub-eeeee',
    ),
    'projects/hub-app/tasks/hub-t0004.md': fm('hub-t0004', 'title: Bez rodiče\nstatus: todo'),
    'projects/hub-app/tasks/hub-t0005.md': fm(
      'hub-t0005',
      'title: Ztracený\nstatus: todo\nparent: hub-nikde',
    ),
    'projects/hub-app/tasks/hub-t0006.md': fm('hub-t0006', 'title: Zrušený\nstatus: cancelled'),
  }

  function start(hash: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, FILES).createClient} />)
  }

  const node = (id: string) => document.querySelector(`.tree-node[data-id="${id}"]`)
  const row = (id: string) => node(id)!.querySelector(':scope > .tree-row')!
  const ids = (section: HTMLElement) =>
    [...section.querySelectorAll(':scope > .tree > .tree-node')].map((n) =>
      n.getAttribute('data-id'),
    )

  it('z nástěnky přepne na hierarchii s vlastní URL a zpět', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    const tabs = screen.getByRole('navigation', { name: 'Pohled na projekt' })
    expect(within(tabs).getByRole('link', { name: 'Nástěnka' }).getAttribute('aria-current')).toBe(
      'page',
    )
    location.hash = within(tabs).getByRole('link', { name: 'Hierarchie' }).getAttribute('href')!
    expect(await screen.findByRole('region', { name: 'Epicy' })).toBeTruthy()
    expect(location.hash).toBe('#/p/hub-app/hierarchy')
    const tabsNow = screen.getByRole('navigation', { name: 'Pohled na projekt' })
    expect(
      within(tabsNow).getByRole('link', { name: 'Hierarchie' }).getAttribute('aria-current'),
    ).toBe('page')
    location.hash = within(tabsNow).getByRole('link', { name: 'Nástěnka' }).getAttribute('href')!
    expect(await screen.findByRole('list', { name: 'Nástěnka' })).toBeTruthy()
  })

  it('ukáže strom Epic → Story → Task a položky bez rodiče zvlášť', async () => {
    start('#/p/hub-app/hierarchy')
    const epics = await screen.findByRole('region', { name: 'Epicy' })
    expect(ids(epics)).toEqual(['hub-eeeee', 'hub-edone'])
    const epicChildren = [...node('hub-eeeee')!.querySelectorAll(':scope > .tree > .tree-node')]
    expect(epicChildren.map((n) => n.getAttribute('data-id'))).toEqual(['hub-sssss', 'hub-t0003'])
    expect(node('hub-sssss')!.querySelectorAll('.tree-node')).toHaveLength(2)
    const loose = screen.getByRole('region', { name: 'Bez rodiče' })
    expect(ids(loose)).toEqual(['hub-t0004', 'hub-t0005', 'hub-t0006'])
    expect(row('hub-t0005').querySelector('.tree-issue')!.textContent).toContain('hub-nikde')
    expect(row('hub-t0004').getAttribute('href')).toBe('#/p/hub-app/item/hub-t0004')
  })

  it('Epic a Story ukazují stav, prioritu a postup, Task stav, assignee a blokaci', async () => {
    start('#/p/hub-app/hierarchy')
    await screen.findByRole('region', { name: 'Epicy' })
    const epic = row('hub-eeeee').textContent!
    expect(epic).toContain('ToDo')
    expect(epic).toContain('high')
    expect(epic).toContain('Děti: 0/2')
    expect(epic).toContain('Tasky: 1/3')
    expect(row('hub-sssss').textContent).toContain('Děti: 1/2')
    expect(row('hub-sssss').textContent).not.toContain('Tasky:')
    const task = row('hub-t0002')
    expect(task.textContent).toContain('In Progress')
    expect(task.textContent).toContain('agent:claude-code')
    expect(task.textContent).toContain('Blokováno: čeká na API')
    expect(task.className).toContain('tree-row-blocked')
    expect(task.querySelector('.priority')).toBeNull()
  })

  it('hotové a zrušené jdou skrýt, rodič otevřených zůstane', async () => {
    start('#/p/hub-app/hierarchy')
    await screen.findByRole('region', { name: 'Epicy' })
    fireEvent.click(screen.getByLabelText('Skrýt hotové a zrušené'))
    expect(node('hub-edone')).toBeNull()
    expect(node('hub-t0001')).toBeNull()
    expect(node('hub-t0006')).toBeNull()
    expect(node('hub-t0002')).not.toBeNull()
    expect(row('hub-sssss').textContent).toContain('Děti: 1/2')
    fireEvent.click(screen.getByLabelText('Skrýt hotové a zrušené'))
    expect(node('hub-edone')).not.toBeNull()
  })
})

describe('App – Roadmapa', () => {
  const ROADMAP = `# Roadmap: Hub App

## Teď
- Správa backlogu (epic hub-2mp4y).

<script>window.hacked = true</script>
`
  const EPIC = `---
id: hub-eeeee
title: Hierarchie
status: todo
---
# Hierarchie

## Popis
Druhá fáze.

## Roadmap
1. Strom.
2. Přehled.

## Log
- 2026-11-29 me: založeno
`
  const BASE: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/epics/hub-eeeee.md': EPIC,
  }

  function start(hash: string, files: HubFiles) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, files).createClient} />)
  }

  it('z nástěnky přepne na Roadmapu s vlastní URL a vykreslí markdown bez skriptů', async () => {
    start('#/p/hub-app', { ...BASE, 'projects/hub-app/ROADMAP.md': ROADMAP })
    await screen.findByRole('list', { name: 'Nástěnka' })
    const tabs = screen.getByRole('navigation', { name: 'Pohled na projekt' })
    location.hash = within(tabs).getByRole('link', { name: 'Roadmapa' }).getAttribute('href')!
    const body = await screen.findByRole('article', { name: 'Roadmapa' })
    expect(location.hash).toBe('#/p/hub-app/roadmap')
    expect(within(body).getByRole('heading', { name: 'Teď', level: 2 })).toBeTruthy()
    expect(body.textContent).toContain('Správa backlogu')
    expect(body.querySelector('script')).toBeNull()
    expect(
      within(screen.getByRole('navigation', { name: 'Pohled na projekt' }))
        .getByRole('link', { name: 'Roadmapa' })
        .getAttribute('aria-current'),
    ).toBe('page')
  })

  it('projekt bez ROADMAP.md ukáže srozumitelnou zprávu', async () => {
    start('#/p/hub-app/roadmap', BASE)
    expect(await screen.findByText(/Projekt zatím nemá Roadmapu/)).toBeTruthy()
    expect(screen.queryByRole('article', { name: 'Roadmapa' })).toBeNull()
  })

  it('detail Epicu má Roadmap nahoře a zvýrazněnou', async () => {
    start('#/p/hub-app/item/hub-eeeee', BASE)
    const roadmap = await screen.findByRole('region', { name: 'Roadmap' })
    expect(roadmap.className).toContain('detail-section-highlight')
    expect(roadmap.textContent).toContain('Strom.')
    const order = [...document.querySelectorAll('.detail-section')].map(
      (el) => el.querySelector('h3')!.textContent,
    )
    expect(order).toEqual(['Roadmap', 'Děti', 'Strom', 'Popis', 'Log'])
    expect(screen.getByRole('button', { name: 'Upravit Roadmap' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Popis' }).className).not.toContain('highlight')
  })
})

describe('App – barva Epicu', () => {
  const fm = (id: string, fields: string) => `---\nid: ${id}\n${fields}\n---\n`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/epics/hub-eeeee.md': fm(
      'hub-eeeee',
      'title: Hierarchie a Roadmapa v UI s dlouhým názvem\nstatus: todo\ncolor: teal',
    ),
    'projects/hub-app/stories/hub-sssss.md': fm(
      'hub-sssss',
      'title: Procházení\nstatus: todo\nparent: hub-eeeee',
    ),
    'projects/hub-app/stories/hub-ooooo.md': fm('hub-ooooo', 'title: Volná story\nstatus: todo'),
    'projects/hub-app/tasks/hub-t0001.md': fm(
      'hub-t0001',
      'title: Pod Story\nstatus: todo\nparent: hub-sssss\nblocked: čeká',
    ),
    'projects/hub-app/tasks/hub-t0002.md': fm(
      'hub-t0002',
      'title: Pod volnou Story\nstatus: todo\nparent: hub-ooooo',
    ),
    'projects/hub-app/tasks/hub-t0003.md': fm('hub-t0003', 'title: Bez rodiče\nstatus: todo'),
  }

  function start(hash: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, FILES).createClient} />)
  }
  const card = (id: string) => document.querySelector(`.card-task[data-id="${id}"]`)!

  it('Task pod Story má proužek a štítek Epicu té Story, blokace je rámeček', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    const task = card('hub-t0001')
    expect(task.className).toContain('card-epic')
    expect(task.className).toContain('epic-teal')
    expect(task.className).toContain('card-blocked')
    const chip = task.querySelector('.epic-chip')!
    expect(chip.getAttribute('title')).toBe('Epic: Hierarchie a Roadmapa v UI s dlouhým názvem')
    expect(chip.querySelector('.epic-chip-name')!.textContent).toBe(
      'Hierarchie a Roadmapa v UI s dlouhým názvem',
    )
  })

  it('Task bez Epicu je neutrální, i pod Story bez Epicu', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    for (const id of ['hub-t0002', 'hub-t0003']) {
      expect(card(id).className).not.toContain('card-epic')
      expect(card(id).querySelector('.epic-chip')).toBeNull()
    }
    expect(card('hub-t0002').querySelector('.card-parent')!.textContent).toBe('Story Volná story')
  })

  it('detail ukazuje štítek Epicu ve stejné barvě', async () => {
    start('#/p/hub-app/item/hub-t0001')
    await screen.findByRole('heading', { name: 'Pod Story', level: 2 })
    const chip = await waitFor(() => {
      const el = document.querySelector('.detail-kicker .epic-chip')
      expect(el).not.toBeNull()
      return el!
    })
    expect(chip.className).toContain('epic-teal')
  })

  it('detail položky bez Epicu štítek nemá', async () => {
    start('#/p/hub-app/item/hub-t0003')
    await screen.findByRole('heading', { name: 'Bez rodiče', level: 2 })
    // Hierarchie z testovacího klienta je načtená po pár mikroúlohách.
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(document.querySelector('.detail-kicker .epic-chip')).toBeNull()
  })

  it('Epic v Hierarchii má proužek své barvy', async () => {
    start('#/p/hub-app/hierarchy')
    await screen.findByRole('region', { name: 'Epicy' })
    const row = document.querySelector('.tree-node[data-id="hub-eeeee"] > .tree-row')!
    expect(row.className).toContain('epic-teal')
  })
})

describe('App – přehled Epiců', () => {
  const fm = (id: string, fields: string) => `---\nid: ${id}\n${fields}\n---\n`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/epics/hub-eeeee.md': fm(
      'hub-eeeee',
      'title: Hierarchie\nstatus: in-progress\npriority: high\ncolor: teal\ncreated: 2026-11-01',
    ),
    'projects/hub-app/epics/hub-edone.md': fm(
      'hub-edone',
      'title: Starý\nstatus: done\ncreated: 2026-10-01',
    ),
    'projects/hub-app/epics/hub-ecanc.md': fm(
      'hub-ecanc',
      'title: Zahozený\nstatus: cancelled\ncreated: 2026-10-02',
    ),
    'projects/hub-app/stories/hub-sssss.md': fm(
      'hub-sssss',
      'title: Procházení\nstatus: todo\nparent: hub-eeeee',
    ),
    'projects/hub-app/tasks/hub-t0001.md': fm(
      'hub-t0001',
      'title: A\nstatus: done\nparent: hub-sssss',
    ),
    'projects/hub-app/tasks/hub-t0002.md': fm(
      'hub-t0002',
      'title: B\nstatus: todo\nparent: hub-sssss',
    ),
    'projects/hub-app/tasks/hub-t0003.md': fm(
      'hub-t0003',
      'title: C\nstatus: cancelled\nparent: hub-eeeee',
    ),
    'projects/hub-app/tasks/hub-t0004.md': fm(
      'hub-t0004',
      'title: D\nstatus: review\nparent: hub-eeeee',
    ),
    'projects/hub-app/tasks/hub-t0005.md': fm('hub-t0005', 'title: Volný\nstatus: todo'),
  }

  function start(hash: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, FILES).createClient} />)
  }
  const epicCard = (id: string) => document.querySelector(`.epic-card[data-id="${id}"]`)

  it('z nástěnky přepne na Epicy s vlastní URL', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    const tabs = screen.getByRole('navigation', { name: 'Pohled na projekt' })
    expect([...tabs.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      'Nástěnka',
      'Epicy',
      'Bug board',
      'Hierarchie',
      'Roadmapa',
    ])
    location.hash = within(tabs).getByRole('link', { name: 'Epicy' }).getAttribute('href')!
    await screen.findByRole('list', { name: 'Epicy' })
    expect(location.hash).toBe('#/p/hub-app/epics')
  })

  it('Epic ukazuje barvu, název, stav, prioritu, postup bez cancelled a počty', async () => {
    start('#/p/hub-app/epics')
    await screen.findByRole('list', { name: 'Epicy' })
    const card = epicCard('hub-eeeee')!
    expect(card.className).toContain('epic-teal')
    expect(card.querySelector('.epic-chip-name')!.textContent).toBe('Hierarchie')
    expect(card.textContent).toContain('In Progress')
    expect(card.querySelector('.priority')!.textContent).toBe('high')
    expect(card.textContent).toContain('1/3 tasků hotovo')
    const counts = [...card.querySelectorAll('.epic-card-counts li')].map((li) => li.textContent)
    expect(counts).toEqual(['ToDo 1', 'Waiting for Review 1', 'Done 1', 'Cancelled 1'])
    const links = [...card.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links).toEqual(['#/p/hub-app/item/hub-eeeee', '#/p/hub-app?parent=hub-eeeee'])
  })

  it('Tasky bez Epicu jsou v souhrnu Bez Epicu', async () => {
    start('#/p/hub-app/epics')
    await screen.findByRole('list', { name: 'Epicy' })
    const none = document.querySelector('.epic-card-none')!
    expect(none.textContent).toContain('Bez Epicu')
    expect(none.textContent).toContain('0/1 tasků hotovo')
  })

  it('zrušené jsou výchozí skryté, hotové jdou skrýt', async () => {
    start('#/p/hub-app/epics')
    await screen.findByRole('list', { name: 'Epicy' })
    expect(epicCard('hub-ecanc')).toBeNull()
    expect(epicCard('hub-edone')).not.toBeNull()
    expect(screen.getByText('Skryté Epicy: 1')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Skrýt hotové'))
    expect(epicCard('hub-edone')).toBeNull()
    fireEvent.click(screen.getByLabelText('Skrýt zrušené'))
    expect(epicCard('hub-ecanc')).not.toBeNull()
    expect(screen.getByText('Skryté Epicy: 1')).toBeTruthy()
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
      screen
        .getByRole('heading', { name: 'Implementation Plan' })
        .closest('section')!
        .querySelector('.muted')!.textContent,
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

  const note = () => (screen.getByLabelText('Poznámka do Logu') as HTMLTextAreaElement).value

  it('při konfliktu nic nepřepíše, ukáže kdo a co změnil a nabídne zopakování', async () => {
    const { files, writes } = start()
    await panel()
    // Někdo jiný mezitím soubor změnil (třeba agent připsal do Logu).
    const external = TASK + '- 2026-11-30 agent:claude-code: Ještě jedna oprava.\n'
    files[PATH] = external
    fireEvent.input(screen.getByLabelText('Poznámka do Logu'), { target: { value: 'Moje' } })
    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Položku mezitím změnil agent:claude-code.')
    expect(alert.textContent).toContain('Nic jsem nepřepsal')
    expect(within(alert).getByRole('list', { name: 'Změny' }).textContent).toBe(
      'Log: 2026-11-30 agent:claude-code: Ještě jedna oprava.',
    )
    expect(files[PATH]).toBe(external)
    expect(writes).toEqual([])
    // Detail už ukazuje novou verzi, poznámka zůstala.
    expect(screen.getByText(/Ještě jedna oprava/, { selector: '.markdown *' })).toBeTruthy()
    expect(note()).toBe('Moje')

    fireEvent.click(within(alert).getByRole('button', { name: 'Zopakovat: → Testing' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(external))
    expect(files[PATH]).toContain('Ještě jedna oprava.\n- ')
    expect(files[PATH]).toMatch(/me: testing: Moje\n$/)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(note()).toBe('')
  })

  it('když stav mezitím změnil agent, vysvětlí proč a nic nezapíše', async () => {
    const { files, writes } = start()
    await panel()
    files[PATH] =
      TASK.replace('status: review', 'status: in-progress') +
      '- 2026-11-30 agent:claude-code: Rework podle review.\n'
    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    const alert = await screen.findByRole('alert')
    const changes = within(alert).getByRole('list', { name: 'Změny' }).textContent
    expect(changes).toContain('Stav: Waiting for Review → In Progress')
    expect(changes).toContain('Log: 2026-11-30 agent:claude-code: Rework podle review.')
    expect(alert.textContent).toContain(
      'Stav se mezitím změnil z Waiting for Review na In Progress, přechod → Testing už neplatí. Nic jsem nezapsal.',
    )
    expect(within(alert).queryByRole('button', { name: /Zopakovat/ })).toBeNull()
    fireEvent.click(within(alert).getByRole('button', { name: 'Zavřít' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(writes).toEqual([])
  })

  it('opakovaný konflikt ukáže jen novou změnu a zopakuje nad nejnovější verzí', async () => {
    const { files, writes } = start()
    await panel()
    const first = TASK + '- 2026-11-30 agent:claude-code: První.\n'
    files[PATH] = first
    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    await screen.findByRole('button', { name: 'Zopakovat: → Testing' })

    const second = first + '- 2026-11-30 agent:jiny: Druhý.\n'
    files[PATH] = second
    fireEvent.click(screen.getByRole('button', { name: 'Zopakovat: → Testing' }))
    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Změny' }).textContent).toBe(
        'Log: 2026-11-30 agent:jiny: Druhý.',
      ),
    )
    expect(screen.getByRole('alert').textContent).toContain('Položku mezitím změnil agent:jiny.')
    expect(writes).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Zopakovat: → Testing' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(second))
    expect(files[PATH]).toMatch(/Druhý\.\n- [\d-]+ me: testing\n$/)
  })

  it('když se aktuální verzi nepodaří načíst, nic nezapíše a nabídne zkusit znovu', async () => {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
      [PATH]: TASK,
    }
    const writes: WriteCall[] = []
    let offline = false
    const base = fakeClients(REPO, files, writes).createClient
    const createClient: typeof base = (session) => {
      const client = base(session)
      const readFile = client.readFile.bind(client)
      client.readFile = async (path: string) => {
        if (offline && path === PATH) throw new GitHubError('network')
        return readFile(path)
      }
      return client
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app/item/hub-aaaaa')
    render(<App createClient={createClient} />)
    await panel()

    const external = TASK + '- 2026-11-30 agent:claude-code: Mezitím.\n'
    files[PATH] = external
    offline = true
    fireEvent.click(screen.getByRole('button', { name: '→ Testing' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Aktuální verzi se nepodařilo načíst')
    expect(writes).toEqual([])

    offline = false
    fireEvent.click(within(alert).getByRole('button', { name: 'Zkusit znovu' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Zopakovat: → Testing' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(external))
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

  it('schválení plánu nezopakuje, když agent mezitím plán změnil', async () => {
    const before = task('čeká na schválení Implementation Planu')
    const { files, writes } = start(before)
    const approve = await screen.findByRole('button', { name: 'Schválit plán' })
    files[PATH] =
      setSection(before, 'Implementation Plan', '1. Nový krok.', []) +
      '- 2026-11-30 agent:claude-code: Plán upraven.\n'
    fireEvent.click(approve)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Změněná sekce: Implementation Plan')
    expect(alert.textContent).toContain(
      'Implementation Plan se mezitím změnil, nejdřív si přečti nový. Nic jsem nezapsal.',
    )
    expect(within(alert).queryByRole('button', { name: /Zopakovat/ })).toBeNull()
    expect(writes).toEqual([])
  })

  it('zápis do Logu po konfliktu zopakuje i po změně stavu', async () => {
    const before = task('')
    const { files, writes } = start(before)
    await screen.findByRole('region', { name: 'Akce' })
    const external = before.replace('status: in-progress', 'status: review')
    files[PATH] = external
    note('Díky.')
    fireEvent.click(screen.getByRole('button', { name: 'Připsat do Logu' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Zopakovat: Připsat do Logu' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(external))
    expect(files[PATH]).toMatch(/status: review[\s\S]*me: Díky\.\n$/)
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

describe('App – nová položka', () => {
  const PROJECT = '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n# Hub App\n'
  const parent = (id: string, title: string, status = 'todo') =>
    `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}\n---\n# ${title}\n\n## Log\n`

  function start(extra: HubFiles = {}) {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': PROJECT,
      'templates/task.md': templateTask,
      'templates/story.md': templateStory,
      'templates/epic.md': templateEpic,
      'projects/hub-app/epics/hub-eeeee.md': parent('hub-eeeee', 'Správa backlogu'),
      'projects/hub-app/stories/hub-sssss.md': parent('hub-sssss', 'Zakládání položek'),
      'projects/hub-app/stories/hub-ss222.md': parent('hub-ss222', 'Hotová story', 'done'),
      ...extra,
    }
    const writes: WriteCall[] = []
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app')
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    return { files, writes }
  }

  async function openForm() {
    fireEvent.click(await screen.findByRole('link', { name: 'Nová položka' }))
    await screen.findByRole('heading', { name: 'Nová položka' })
    await waitFor(() =>
      expect((screen.getByLabelText(/Rodič/) as HTMLSelectElement).disabled).toBe(false),
    )
  }

  const parentOptions = () =>
    [...(screen.getByLabelText(/Rodič/) as HTMLSelectElement).options].map((o) => o.value)

  it('z nástěnky otevře formulář s vlastní URL', async () => {
    start()
    await openForm()
    expect(location.hash).toBe('#/p/hub-app/new')
    expect((screen.getByLabelText('Task') as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('Priorita') as HTMLSelectElement).value).toBe('medium')
  })

  it('rodiče nabízí podle typu: Task pod Story/Epic, Story pod Epic, Epic bez rodiče', async () => {
    start()
    await openForm()
    expect(parentOptions()).toEqual(['', 'hub-eeeee', 'hub-sssss'])
    fireEvent.click(screen.getByLabelText('Story'))
    await waitFor(() => expect(parentOptions()).toEqual(['', 'hub-eeeee']))
    fireEvent.click(screen.getByLabelText('Epic'))
    await waitFor(() => expect(screen.queryByLabelText(/Rodič/)).toBeNull())
  })

  it('změna typu zahodí rodiče, který už nejde', async () => {
    const { writes } = start()
    await openForm()
    fireEvent.change(screen.getByLabelText(/Rodič/), { target: { value: 'hub-sssss' } })
    fireEvent.click(screen.getByLabelText('Story'))
    await waitFor(() => expect(parentOptions()).toEqual(['', 'hub-eeeee']))
    expect((screen.getByLabelText(/Rodič/) as HTMLSelectElement).value).toBe('')
    fireEvent.input(screen.getByLabelText('Název'), { target: { value: 'Story' } })
    fireEvent.click(screen.getByRole('button', { name: 'Založit Story' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(parseItem(writes[0]!.content).fields.parent).toBe('')
  })

  it('založí Task jedním commitem a otevře jeho detail', async () => {
    const { files, writes } = start()
    await openForm()
    fireEvent.input(screen.getByLabelText('Název'), { target: { value: 'Export do CSV' } })
    fireEvent.change(screen.getByLabelText('Priorita'), { target: { value: 'high' } })
    fireEvent.change(screen.getByLabelText(/Rodič/), { target: { value: 'hub-sssss' } })
    fireEvent.click(screen.getByRole('button', { name: 'Založit Task' }))

    await waitFor(() => expect(writes).toHaveLength(1))
    const write = writes[0]!
    const id = parseItem(write.content).fields.id!
    expect(id).toMatch(/^hub-[abcdefghjkmnpqrstuvwxyz23456789]{5}$/)
    expect(write).toMatchObject({
      path: `projects/hub-app/tasks/${id}.md`,
      sha: null,
      message: `${id}: založeno`,
    })
    expect(parseItem(files[write.path]!).fields).toMatchObject({
      title: 'Export do CSV',
      status: 'refinement',
      priority: 'high',
      parent: 'hub-sssss',
    })
    await screen.findByRole('heading', { name: 'Export do CSV' })
    expect(location.hash).toBe(`#/p/hub-app/item/${id}`)
    expect(screen.getByText(/me: Založeno\./)).toBeTruthy()
  })

  it('bez názvu nic nezapíše', async () => {
    const { writes } = start()
    await openForm()
    fireEvent.click(screen.getByRole('button', { name: 'Založit Task' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Napiš název')
    expect(writes).toEqual([])
  })

  it('chyba zápisu formulář nevymaže', async () => {
    const { files, writes } = start()
    delete files['templates/task.md']
    await openForm()
    fireEvent.input(screen.getByLabelText('Název'), { target: { value: 'Nápad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Založit Task' }))
    expect((await screen.findByRole('alert')).textContent).toContain('chybí šablona')
    expect((screen.getByLabelText('Název') as HTMLInputElement).value).toBe('Nápad')
    expect(writes).toEqual([])
  })

  it('projekt bez klíče založení nenabídne', async () => {
    start({ 'projects/hub-app/PROJECT.md': '---\ntitle: Hub App\nstatus: active\n---\n' })
    fireEvent.click(await screen.findByRole('link', { name: 'Nová položka' }))
    expect((await screen.findByRole('alert')).textContent).toContain('key')
    expect(screen.queryByRole('button', { name: /Založit/ })).toBeNull()
  })
})

describe('App – úprava hlavičky', () => {
  const TASK = `---
id: hub-aaaaa
title: Přihlášení
status: in-progress
priority: medium
parent: hub-sssss
assignee: agent:claude-code
repo:
pr:
blocked:
plan-approval: false
claimed-at: 2026-11-29T13:21:00Z
labels: [auth]
created: 2026-11-29
---
# Přihlášení

## Popis
Text.

## Log
- 2026-11-29 agent:claude-code: Claim.
`
  const STORY = (id: string, title: string, status = 'todo') =>
    `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}\nparent:\n---\n# ${title}\n`
  const PATH = 'projects/hub-app/tasks/hub-aaaaa.md'

  function start(path = PATH, extra: HubFiles = {}) {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
      [PATH]: TASK,
      'projects/hub-app/stories/hub-sssss.md': STORY('hub-sssss', 'Přehled práce'),
      'projects/hub-app/stories/hub-ttttt.md': STORY('hub-ttttt', 'Zakládání'),
      'projects/hub-app/stories/hub-ddddd.md': STORY('hub-ddddd', 'Hotová', 'done'),
      'projects/hub-app/epics/hub-eeeee.md': STORY('hub-eeeee', 'Správa backlogu'),
      ...extra,
    }
    const writes: WriteCall[] = []
    const id = path.replace(/^.*\/(hub-\w+)\.md$/, '$1')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/#/p/hub-app/item/${id}`)
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    return { files, writes }
  }

  async function open() {
    fireEvent.click(await screen.findByRole('button', { name: 'Upravit hlavičku' }))
    return screen.getByRole('region', { name: 'Úprava hlavičky' })
  }

  const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement

  it('nenabízí pole workflow', async () => {
    start()
    const panel = await open()
    const names = [...panel.querySelectorAll('input, select, textarea')].map(
      (el) => (el as HTMLInputElement).name,
    )
    expect(names).toEqual(['title', 'priority', 'labels', 'parent'])
  })

  it('změna názvu = jeden commit, upraví title i nadpis a nic jiného', async () => {
    const { files, writes } = start()
    await open()
    expect(screen.getByRole('button', { name: 'Uložit název' })).toHaveProperty('disabled', true)
    fireEvent.input(input('Název'), { target: { value: 'Přihlášení tokenem' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit název' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({
      path: PATH,
      sha: fakeSha(TASK),
      message: 'hub-aaaaa: úprava title',
    })
    expect(files[PATH]).toMatch(
      new RegExp(
        '^' +
          escape(
            TASK.replace('title: Přihlášení\n', 'title: Přihlášení tokenem\n').replace(
              '# Přihlášení\n',
              '# Přihlášení tokenem\n',
            ),
          ) +
          '- \\d{4}-\\d{2}-\\d{2} me: title: Přihlášení → Přihlášení tokenem\\n$',
      ),
    )
    await waitFor(() =>
      expect(document.querySelector('.detail-title')!.textContent).toBe('Přihlášení tokenem'),
    )
  })

  it('priorita a labels se ukládají každé zvlášť', async () => {
    const { files, writes } = start()
    await open()
    fireEvent.change(input('Priorita'), { target: { value: 'high' } })
    fireEvent.input(input('Labels (oddělené čárkou)'), { target: { value: 'auth, ui' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit prioritu' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-aaaaa: úprava priority')
    expect(writes[0]!.content).toContain('labels: [auth]\n')
    // Rozepsané labels po uložení priority zůstaly.
    expect(input('Labels (oddělené čárkou)').value).toBe('auth, ui')
    fireEvent.click(screen.getByRole('button', { name: 'Uložit labels' }))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toMatchObject({
      sha: fakeSha(writes[0]!.content),
      message: 'hub-aaaaa: úprava labels',
    })
    expect(files[PATH]).toContain('priority: high\n')
    expect(files[PATH]).toContain('labels: [auth, ui]\n')
    expect(files[PATH]).toMatch(
      /me: priority: medium → high\n- [\d-]+ me: labels: \[auth\] → \[auth, ui\]\n$/,
    )
  })

  it('rodiče nabízí podle README bez sebe a hotových, jde ho smazat', async () => {
    const { files, writes } = start()
    await open()
    const select = input('Rodič (Story nebo Epic, volitelné)') as unknown as HTMLSelectElement
    await waitFor(() => expect(select.disabled).toBe(false))
    const values = [...select.options].map((o) => o.value)
    expect(values).toEqual(['', 'hub-eeeee', 'hub-sssss', 'hub-ttttt'])
    expect(select.value).toBe('hub-sssss')

    fireEvent.change(select, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit rodiče' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-aaaaa: úprava parent')
    expect(files[PATH]).toContain('\nparent:\n')
    expect(files[PATH]).toMatch(/me: parent: hub-sssss → —\n$/)
    // Soubor zůstal na svém místě.
    expect(writes[0]!.path).toBe(PATH)
  })

  it('Story nabízí jen Epicy, Epic rodiče nemá', async () => {
    const storyPath = 'projects/hub-app/stories/hub-ttttt.md'
    start(storyPath)
    await open()
    const select = input('Rodič (Epic, volitelné)') as unknown as HTMLSelectElement
    await waitFor(() => expect(select.disabled).toBe(false))
    expect([...select.options].map((o) => o.value)).toEqual(['', 'hub-eeeee'])
    cleanup()
    start('projects/hub-app/epics/hub-eeeee.md')
    const panel = await open()
    expect(panel.querySelector('select[name="parent"]')).toBeNull()
  })

  it('při konfliktu nic nepřepíše, rozepsaný název zůstane a jde zopakovat', async () => {
    const { files, writes } = start()
    await open()
    const external = TASK + '- 2026-11-30 agent:claude-code: Mezitím.\n'
    files[PATH] = external
    fireEvent.input(input('Název'), { target: { value: 'Nový název' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit název' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Nic jsem nepřepsal')
    expect(files[PATH]).toBe(external)
    expect(writes).toEqual([])
    expect(input('Název').value).toBe('Nový název')

    fireEvent.click(screen.getByRole('button', { name: 'Zopakovat: Uložit název' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(external))
    expect(files[PATH]).toContain('Mezitím.\n- ')
    expect(files[PATH]).toContain('title: Nový název')
  })

  it('když stejné pole mezitím změnil někdo jiný, nic nezapíše', async () => {
    const { files, writes } = start()
    await open()
    files[PATH] = TASK.replace(/^priority: .*$/m, 'priority: low')
    fireEvent.change(screen.getByRole('combobox', { name: 'Priorita' }), {
      target: { value: 'high' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit prioritu' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Prioritu mezitím změnil někdo jiný')
    expect(alert.textContent).toContain('Položku mezitím změnil někdo jiný.')
    expect(within(alert).queryByRole('button', { name: /Zopakovat/ })).toBeNull()
    expect(writes).toEqual([])
  })
})

describe('App – úprava Popisu a AC', () => {
  const PATH = 'projects/hub-app/tasks/hub-aaaaa.md'
  const EPIC_PATH = 'projects/hub-app/epics/hub-eeeee.md'

  function start(content: string = realTask.replace(/hub-h4bn9/g, 'hub-aaaaa'), path = PATH) {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
      [path]: content,
    }
    const writes: WriteCall[] = []
    const id = path.replace(/^.*\/(hub-\w+)\.md$/, '$1')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/#/p/hub-app/item/${id}`)
    render(<App createClient={fakeClients(REPO, files, writes).createClient} />)
    return { files, writes, content }
  }

  const textarea = () => screen.getByLabelText(/^Text sekce/) as HTMLTextAreaElement

  it('upravit jde jen Popis a AC, ne Log, plán ani Result', async () => {
    start()
    await screen.findByRole('heading', { name: 'Log', level: 3 })
    const editable = screen
      .getAllByRole('button', { name: /^Upravit / })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(editable).toEqual(['Upravit hlavičku', 'Upravit Popis', 'Upravit Acceptance Criteria'])
  })

  it('úprava s náhledem zapíše jen sekci jedním commitem', async () => {
    const { files, writes, content } = start()
    fireEvent.click(await screen.findByRole('button', { name: 'Upravit Popis' }))
    expect(textarea().value).toBe(getSection(parseItem(content), 'Popis'))
    fireEvent.input(textarea(), { target: { value: 'Nový **popis**.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Náhled' }))
    const preview = screen.getByRole('region', { name: 'Náhled: Popis' })
    expect(preview.querySelector('strong')!.textContent).toBe('popis')
    expect(document.querySelector('.section-editor')!.className).toContain('mode-preview')
    fireEvent.click(screen.getByRole('button', { name: 'Úprava' }))
    expect(document.querySelector('.section-editor')!.className).toContain('mode-edit')

    fireEvent.click(screen.getByRole('button', { name: 'Uložit' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ path: PATH, message: 'hub-aaaaa: úprava Popis' })
    expect(files[PATH]).toMatch(
      new RegExp(
        '^' +
          escape(setSection(content, 'Popis', 'Nový **popis**.')) +
          '- \\d{4}-\\d{2}-\\d{2} me: úprava Popis\\n$',
      ),
    )
    await waitFor(() => expect(document.querySelector('.section-editor')).toBeNull())
    expect(screen.getByText('popis').tagName).toBe('STRONG')
  })

  it('nadpis ## v textu odmítne a nic nezapíše', async () => {
    const { writes } = start()
    fireEvent.click(await screen.findByRole('button', { name: 'Upravit Popis' }))
    fireEvent.input(textarea(), { target: { value: 'a\n## Log\nb' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit' }))
    expect((await screen.findByRole('alert')).textContent).toContain('nadpis')
    expect(writes).toEqual([])
  })

  it('chybějící Roadmapu u Epicu ukáže a jde vyplnit', async () => {
    const epic =
      '---\nid: hub-eeeee\ntitle: E\nstatus: refinement\n---\n# E\n\n## Popis\nP\n\n## Log\n'
    const { files, writes } = start(epic, EPIC_PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'Upravit Roadmap' }))
    fireEvent.input(textarea(), { target: { value: '1. První' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(files[EPIC_PATH]).toMatch(
      /## Popis\nP\n\n## Roadmap\n1\. První\n\n## Log\n- [\d-]+ me: úprava Roadmap\n$/,
    )
  })

  it('při konfliktu nic nepřepíše a rozepsaný text zůstane', async () => {
    const { files, writes, content } = start()
    fireEvent.click(await screen.findByRole('button', { name: 'Upravit Popis' }))
    const external = content + '- 2026-11-30 agent:claude-code: Mezitím.\n'
    files[PATH] = external
    fireEvent.input(textarea(), { target: { value: 'Můj text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Nic jsem nepřepsal')
    expect(files[PATH]).toBe(external)
    expect(textarea().value).toBe('Můj text')
    fireEvent.click(screen.getByRole('button', { name: 'Zopakovat: Uložit Popis' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.sha).toBe(fakeSha(external))
    expect(getSection(parseItem(files[PATH]!), 'Popis')).toBe('Můj text')
  })

  it('když Popis mezitím změnil někdo jiný, nic nezapíše a text zůstane', async () => {
    const { files, writes, content } = start()
    fireEvent.click(await screen.findByRole('button', { name: 'Upravit Popis' }))
    files[PATH] = setSection(content, 'Popis', 'Cizí text', [])
    fireEvent.input(textarea(), { target: { value: 'Můj text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uložit' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Změněná sekce: Popis')
    expect(alert.textContent).toContain('Sekci Popis mezitím změnil někdo jiný')
    expect(within(alert).queryByRole('button', { name: /Zopakovat/ })).toBeNull()
    expect(textarea().value).toBe('Můj text')
    expect(writes).toEqual([])
  })

  it('posun do ToDo bez Popisu a AC varuje a zapíše až po potvrzení', async () => {
    const draft = fillTemplate(
      templateTask,
      { id: 'hub-aaaaa', title: 'Nápad', created: '2026-11-29' },
      'task',
    )
    const { files, writes } = start(draft)
    fireEvent.click(await screen.findByRole('button', { name: '→ ToDo' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Popis, Acceptance Criteria')
    expect(writes).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Zpět' }))
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '→ ToDo' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Přesto posunout do ToDo' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-aaaaa: todo')
    expect(files[PATH]).toContain('status: todo\n')
  })

  it('připravená položka jde do ToDo bez varování', async () => {
    const ready = realStory.replace('status: todo', 'status: refinement')
    const path = 'projects/hub-app/stories/hub-x39b6.md'
    const { writes } = start(ready, path)
    fireEvent.click(await screen.findByRole('button', { name: '→ ToDo' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.message).toBe('hub-x39b6: todo')
  })
})

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

describe('App – rychlé zachycení nápadu', () => {
  const PROJECT = '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n# Hub App\n'
  const EXISTING =
    '---\nid: hub-bbbbb\ntitle: Kanban\nstatus: refinement\npriority: medium\n---\n# Kanban\n'

  function start(extra: HubFiles = {}, wrap: (files: HubFiles) => HubFiles = (f) => f) {
    const files: HubFiles = {
      'projects/hub-app/PROJECT.md': PROJECT,
      'templates/task.md': templateTask,
      'projects/hub-app/tasks/hub-bbbbb.md': EXISTING,
      ...extra,
    }
    const writes: WriteCall[] = []
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', '/#/p/hub-app')
    render(<App createClient={fakeClients(REPO, wrap(files), writes).createClient} />)
    return { files, writes }
  }

  const field = () => screen.getByLabelText('Nový nápad') as HTMLInputElement
  const refinement = () => screen.getByRole('listitem', { name: 'Refinement' })

  async function type(value: string) {
    await screen.findByRole('list', { name: 'Nástěnka' })
    fireEvent.input(field(), { target: { value } })
  }

  it('Enter založí Task jedním commitem a karta je hned v Refinementu', async () => {
    const { files, writes } = start()
    await type('  Tmavý   režim ')
    fireEvent.submit(field().form!)
    await waitFor(() => expect(writes).toHaveLength(1))
    const [write] = writes
    const id = write!.message.replace(/: založeno$/, '')
    expect(write).toMatchObject({ sha: null, path: `projects/hub-app/tasks/${id}.md` })
    const { fields, heading } = parseItem(files[write!.path]!)
    expect(fields).toMatchObject({ id, title: 'Tmavý režim', status: 'refinement' })
    expect(heading).toBe('Tmavý režim')

    await waitFor(() => expect(refinement().querySelector(`[data-id="${id}"]`)).not.toBeNull())
    expect(refinement().textContent).toContain('Tmavý režim')
    expect(refinement().textContent).toContain('Kanban')
    expect(field().value).toBe('')
    expect(document.activeElement).toBe(field())
  })

  it('tlačítko Přidat funguje stejně a jde přidat další nápad', async () => {
    const { writes } = start()
    await type('První')
    fireEvent.click(screen.getByRole('button', { name: 'Přidat nápad' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    await waitFor(() => expect(field().value).toBe(''))
    fireEvent.input(field(), { target: { value: 'Druhý' } })
    fireEvent.click(screen.getByRole('button', { name: 'Přidat nápad' }))
    await waitFor(() => expect(writes).toHaveLength(2))
    await waitFor(() => expect(refinement().textContent).toContain('Druhý'))
    expect(refinement().textContent).toContain('První')
  })

  it('prázdný název nic nezapíše', async () => {
    const { writes } = start()
    await type('   ')
    fireEvent.submit(field().form!)
    expect((await screen.findByRole('alert')).textContent).toContain('Napiš název')
    expect(writes).toEqual([])
  })

  it('chyba sítě text v poli nesmaže', async () => {
    const { writes } = start(
      {},
      (files) =>
        new Proxy(files, {
          set: () => {
            throw new GitHubError('network', null)
          },
        }),
    )
    await type('Nápad')
    fireEvent.submit(field().form!)
    expect((await screen.findByRole('alert')).textContent).toBeTruthy()
    expect(field().value).toBe('Nápad')
    expect(writes).toEqual([])
    expect(screen.getByRole('button', { name: 'Přidat nápad' })).toHaveProperty('disabled', false)
  })

  it('chybějící šablona text nesmaže', async () => {
    const { files, writes } = start()
    delete files['templates/task.md']
    await type('Nápad')
    fireEvent.submit(field().form!)
    expect((await screen.findByRole('alert')).textContent).toContain('chybí šablona')
    expect(field().value).toBe('Nápad')
    expect(writes).toEqual([])
  })

  it('projekt bez klíče pole nenabízí', async () => {
    start({ 'projects/hub-app/PROJECT.md': '---\ntitle: Hub App\nstatus: active\n---\n' })
    await screen.findByRole('list', { name: 'Nástěnka' })
    expect(screen.queryByLabelText('Nový nápad')).toBeNull()
  })
})

describe('App – Bug board', () => {
  const fm = (id: string, fields: string) => `---\nid: ${id}\n${fields}\n---\n`
  const FILES: HubFiles = {
    'projects/hub-app/PROJECT.md': '---\nkey: hub\ntitle: Hub App\nstatus: active\n---\n',
    'projects/hub-app/epics/hub-eeeee.md': fm('hub-eeeee', 'title: Hierarchie\nstatus: todo'),
    'projects/hub-app/tasks/hub-t0001.md': fm('hub-t0001', 'title: Obyčejný task\nstatus: todo'),
    'projects/hub-app/bugs/hub-b0001.md': fm(
      'hub-b0001',
      'title: Padá export\nstatus: in-progress\npriority: high\nparent: hub-eeeee',
    ),
    'projects/hub-app/bugs/hub-b0002.md': fm('hub-b0002', 'title: Špatná barva\nstatus: todo'),
    'projects/hub-app/bugs/hub-b0003.md': fm('hub-b0003', 'title: Zrušený bug\nstatus: cancelled'),
  }

  function start(hash: string, writes: WriteCall[] = []) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STORED))
    history.replaceState(null, '', `/${hash}`)
    render(<App createClient={fakeClients(REPO, { ...FILES }, writes).createClient} />)
  }
  const cards = () =>
    [...document.querySelectorAll('.card-task')].map((c) => c.getAttribute('data-id')).sort()

  it('záložka Bug board vede na vlastní URL', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    const tabs = screen.getByRole('navigation', { name: 'Pohled na projekt' })
    location.hash = within(tabs).getByRole('link', { name: 'Bug board' }).getAttribute('href')!
    await screen.findByRole('list', { name: 'Bug board' })
    expect(location.hash).toBe('#/p/hub-app/bugs')
  })

  it('je to kanban jen s Bugy ve sloupcích podle stavu, zrušené skryté', async () => {
    start('#/p/hub-app/bugs')
    await screen.findByRole('list', { name: 'Bug board' })
    expect(cards()).toEqual(['hub-b0001', 'hub-b0002'])
    expect(
      within(screen.getByRole('listitem', { name: 'In Progress' })).getByText('Padá export'),
    ).toBeTruthy()
    expect(
      within(screen.getByRole('listitem', { name: 'ToDo' })).getByText('Špatná barva'),
    ).toBeTruthy()
    expect(screen.queryByRole('listitem', { name: 'Cancelled' })).toBeNull()
  })

  it('Bug má vlastní barvu a ikonu brouka a ukazuje rodiče', async () => {
    start('#/p/hub-app/bugs')
    await screen.findByRole('list', { name: 'Bug board' })
    const card = document.querySelector('[data-id="hub-b0001"]')!
    expect(card.className).toContain('card-bug')
    expect(card.querySelector('.badge-bug .bug-icon')).toBeTruthy()
    expect(card.textContent).toContain('Hierarchie')
  })

  it('nástěnka Tasků Bugy neukazuje', async () => {
    start('#/p/hub-app')
    await screen.findByRole('list', { name: 'Nástěnka' })
    expect(cards()).toEqual(['hub-t0001'])
  })

  it('Bug jde přesunout mezi sloupci stejně jako Task', async () => {
    const writes: WriteCall[] = []
    start('#/p/hub-app/bugs', writes)
    await screen.findByRole('list', { name: 'Bug board' })
    fireEvent.change(screen.getByLabelText('Přesunout kartu hub-b0002 do'), {
      target: { value: 'in-progress' },
    })
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]!.path).toBe('projects/hub-app/bugs/hub-b0002.md')
    expect(writes[0]!.content).toContain('status: in-progress')
  })

  it('detail Bugu ukáže štítek Bug', async () => {
    start('#/p/hub-app/item/hub-b0001')
    expect(await screen.findByRole('heading', { name: 'Padá export' })).toBeTruthy()
    expect(document.querySelector('.detail-kicker .badge-bug')?.textContent).toContain('Bug')
  })
})
