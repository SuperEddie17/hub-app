import { describe, expect, it } from 'vitest'
import { fakeHubClient, fakeSha, type HubFiles, type WriteCall } from '../app/test-utils'
import {
  MAX_CREATE_ATTEMPTS,
  allowedParentKinds,
  canHaveParent,
  createItem,
  fillTemplate,
  loadParentOptions,
  loadTakenIds,
  loadTemplate,
} from './create'
import { GitHubError, type GitHubClient } from './github'
import { parseItem } from './item'
import type { Project } from './projects'
// Kopie šablon z `templates/` hubu 1:1.
import templateTask from './__fixtures__/template-task.md?raw'
import templateEpic from './__fixtures__/template-epic.md?raw'
import templateStory from './__fixtures__/template-story.md?raw'

const PROJECT: Project = {
  slug: 'hub-app',
  key: 'hub',
  title: 'Hub App',
  status: 'active',
  repo: '',
}

const TEMPLATES: HubFiles = {
  'templates/task.md': templateTask,
  'templates/story.md': templateStory,
  'templates/epic.md': templateEpic,
}

const item = (id: string, title: string, status = 'todo') =>
  `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}\n---\n# ${title}\n\n## Log\n`

function hub(extra: HubFiles = {}) {
  const files: HubFiles = { ...TEMPLATES, ...extra }
  const writes: WriteCall[] = []
  return { files, writes, client: fakeHubClient(files, undefined, writes) }
}

describe('fillTemplate na šablonách hubu', () => {
  it('Task', () => {
    const text = fillTemplate(
      templateTask,
      { id: 'hub-k7f2q', title: 'Export do CSV', created: '2026-11-30', parent: 'hub-x39b6' },
      'task',
    )
    expect(text).toBe(`---
id: hub-k7f2q
title: Export do CSV
status: refinement
priority: medium
parent: hub-x39b6
assignee:
repo:
pr:
blocked:
plan-approval: false
claimed-at:
labels: []
created: 2026-11-30
---
# Export do CSV

## Popis

## Acceptance Criteria
- [ ] ...

## Implementation Plan
_Vyplní Assignee po převzetí._

## Result
_Jen u tasků bez kódu._

## Log
- 2026-11-30 me: Založeno.
`)
  })

  it('Story', () => {
    const text = fillTemplate(
      templateStory,
      { id: 'hub-abcde', title: 'Sdílení odkazu', created: '2026-11-30', priority: 'high' },
      'story',
    )
    expect(text).toBe(`---
id: hub-abcde
title: Sdílení odkazu
status: refinement
priority: high
parent:
assignee:
blocked:
labels: []
created: 2026-11-30
---
# Sdílení odkazu

## Popis
Jako <kdo> chci <co>, abych <proč>.

## Acceptance Criteria
- [ ] ...

## Log
- 2026-11-30 me: Založeno.
`)
  })

  it('Epic', () => {
    const text = fillTemplate(
      templateEpic,
      { id: 'hub-zzzzz', title: 'Offline režim', created: '2026-11-30', priority: 'low' },
      'epic',
    )
    expect(text).toBe(`---
id: hub-zzzzz
title: Offline režim
status: refinement
priority: low
assignee:
blocked:
labels: []
created: 2026-11-30
---
# Offline režim

## Popis

## Roadmap
Co má epic obsahovat a v jakém pořadí.

## Log
- 2026-11-30 me: Založeno.
`)
  })

  it('název s dvojtečkou dá do uvozovek, nadpis nechá, jak je', () => {
    const text = fillTemplate(
      templateTask,
      { id: 'hub-k7f2q', title: '  Bug:  pád   při # startu ', created: '2026-11-30' },
      'task',
    )
    expect(text).toContain('title: "Bug: pád při # startu"\n')
    expect(text).toContain('\n# Bug: pád při # startu\n')
    expect(parseItem(text).fields.title).toBe('Bug: pád při # startu')
  })

  it('odmítne prázdný název a šablonu bez hlavičky nebo Logu', () => {
    const values = { id: 'hub-k7f2q', title: ' ', created: '2026-11-30' }
    expect(() => fillTemplate(templateTask, values, 'task')).toThrow('Napiš název')
    const ok = { ...values, title: 'X' }
    expect(() => fillTemplate('# Bez hlavičky\n\n## Log\n', ok, 'task')).toThrow('hlavičku')
    expect(() => fillTemplate('---\nid: x\n---\n# X\n', ok, 'task')).toThrow('## Log')
  })
})

describe('pravidla rodiče', () => {
  it('Task pod Story nebo Epic, Story pod Epic, Epic bez rodiče', () => {
    expect(allowedParentKinds('task')).toEqual(['story', 'epic'])
    expect(allowedParentKinds('story')).toEqual(['epic'])
    expect(allowedParentKinds('epic')).toEqual([])
    expect(canHaveParent('story', 'story')).toBe(false)
    expect(canHaveParent('task', 'task')).toBe(false)
  })

  it('nabídne aktivní Epicy a Story podle typu, seřazené', async () => {
    const { client } = hub({
      'projects/hub-app/epics/hub-eeee2.md': item('hub-eeee2', 'Zálohy'),
      'projects/hub-app/epics/hub-eeee3.md': item('hub-eeee3', 'Hotový', 'done'),
      'projects/hub-app/epics/hub-eeee4.md': item('hub-eeee4', 'Archiv'),
      'projects/hub-app/stories/hub-sssss.md': item('hub-sssss', 'Alfa'),
      'projects/hub-app/stories/hub-ssss2.md': item('hub-ssss2', 'Zrušená', 'cancelled'),
      'projects/hub-app/tasks/hub-ttttt.md': item('hub-ttttt', 'Task'),
    })
    const forTask = await loadParentOptions(client, 'hub-app', 'task')
    expect(forTask.map((o) => `${o.kind}:${o.id}`)).toEqual([
      'epic:hub-eeee4',
      'epic:hub-eeee2',
      'story:hub-sssss',
    ])
    const forStory = await loadParentOptions(client, 'hub-app', 'story')
    expect(forStory.map((o) => o.id)).toEqual(['hub-eeee4', 'hub-eeee2'])
    expect(await loadParentOptions(client, 'hub-app', 'epic')).toEqual([])
  })

  it('projekt bez epics/ a stories/ nemá rodiče', async () => {
    const { client } = hub()
    expect(await loadParentOptions(client, 'hub-app', 'task')).toEqual([])
  })
})

describe('Bug', () => {
  it('smí být pod Story nebo Epicem, ne pod Taskem ani Bugem', () => {
    expect(allowedParentKinds('bug')).toEqual(['story', 'epic'])
    expect(canHaveParent('bug', 'epic')).toBe(true)
    expect(canHaveParent('bug', 'story')).toBe(true)
    expect(canHaveParent('bug', 'task')).toBe(false)
    expect(canHaveParent('bug', 'bug')).toBe(false)
    expect(canHaveParent('task', 'bug')).toBe(false)
  })

  it('založí se do bugs/ podle šablony Tasku, když hub šablonu bug.md nemá', async () => {
    const { client, writes } = hub({
      'projects/hub-app/epics/hub-eeeee.md': item('hub-eeeee', 'Epic'),
    })
    const created = await createItem(
      client,
      PROJECT,
      { kind: 'bug', title: 'Padá export', parent: { id: 'hub-eeeee', kind: 'epic' } },
      { date: '2026-11-30', generateId: () => 'hub-b0001' },
    )
    expect(created.path).toBe('projects/hub-app/bugs/hub-b0001.md')
    expect(writes[0]).toMatchObject({ sha: null, message: 'hub-b0001: založeno' })
    expect(parseItem(created.content).fields).toMatchObject({
      id: 'hub-b0001',
      status: 'refinement',
      parent: 'hub-eeeee',
    })
  })

  it('preferuje templates/bug.md, když v hubu je', async () => {
    const { client } = hub({
      'templates/bug.md': templateTask.replace('## Popis', '## Popis\nKroky k reprodukci'),
    })
    const created = await createItem(
      client,
      PROJECT,
      { kind: 'bug', title: 'X' },
      { date: '2026-11-30', generateId: () => 'hub-b0002' },
    )
    expect(created.content).toContain('Kroky k reprodukci')
  })

  it('Bug pod Taskem je odmítnutý', async () => {
    const { client } = hub()
    await expect(
      createItem(
        client,
        PROJECT,
        { kind: 'bug', title: 'X', parent: { id: 'hub-ttttt', kind: 'task' } },
        { date: '2026-11-30' },
      ),
    ).rejects.toThrow(/nemůže patřit pod/)
  })
})

describe('createItem', () => {
  const options = (...ids: string[]) => ({
    date: '2026-11-30',
    generateId: () => ids.shift() ?? 'hub-zzzzz',
  })

  it('zapíše nový soubor jedním commitem <id>: založeno', async () => {
    const { client, files, writes } = hub({
      'projects/hub-app/stories/hub-x39b6.md': item('hub-x39b6', 'Story'),
    })
    const created = await createItem(
      client,
      PROJECT,
      {
        kind: 'task',
        title: 'Export',
        priority: 'high',
        parent: { id: 'hub-x39b6', kind: 'story' },
      },
      options('hub-k7f2q'),
    )
    expect(created.id).toBe('hub-k7f2q')
    expect(created.path).toBe('projects/hub-app/tasks/hub-k7f2q.md')
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({
      path: 'projects/hub-app/tasks/hub-k7f2q.md',
      sha: null,
      message: 'hub-k7f2q: založeno',
    })
    expect(created.sha).toBe(fakeSha(files[created.path]!))
    const { fields, heading, sections } = parseItem(files[created.path]!)
    expect(fields).toMatchObject({
      id: 'hub-k7f2q',
      title: 'Export',
      status: 'refinement',
      priority: 'high',
      parent: 'hub-x39b6',
      created: '2026-11-30',
    })
    expect(heading).toBe('Export')
    expect(sections[sections.length - 1]).toEqual({
      title: 'Log',
      body: '- 2026-11-30 me: Založeno.',
    })
  })

  it('Story a Epic jdou do stories/ a epics/', async () => {
    const { client, writes } = hub()
    await createItem(client, PROJECT, { kind: 'story', title: 'S' }, options('hub-sssss'))
    await createItem(client, PROJECT, { kind: 'epic', title: 'E' }, options('hub-eeeee'))
    expect(writes.map((w) => w.path)).toEqual([
      'projects/hub-app/stories/hub-sssss.md',
      'projects/hub-app/epics/hub-eeeee.md',
    ])
  })

  it('ID vybírá mimo všechny položky projektu', async () => {
    const { client } = hub({
      'projects/hub-app/tasks/hub-aaaaa.md': item('hub-aaaaa', 'A'),
      'projects/hub-app/stories/hub-bbbbb.md': item('hub-bbbbb', 'B'),
      'projects/hub-app/epics/hub-ccccc.md': item('hub-ccccc', 'C'),
    })
    expect([...(await loadTakenIds(client, 'hub-app'))].sort()).toEqual([
      'hub-aaaaa',
      'hub-bbbbb',
      'hub-ccccc',
    ])
    let seen: ReadonlySet<string> = new Set()
    await createItem(
      client,
      PROJECT,
      { kind: 'task', title: 'X' },
      {
        date: '2026-11-30',
        generateId: (_key, taken) => {
          seen = new Set(taken)
          return 'hub-ddddd'
        },
      },
    )
    expect([...seen].sort()).toEqual(['hub-aaaaa', 'hub-bbbbb', 'hub-ccccc'])
  })

  it('když soubor s ID mezitím vznikl, nic nepřepíše a zkusí nové ID', async () => {
    const { client, files, writes } = hub()
    // Jiný zápis založil hub-aaaaa až po načtení seznamu ID.
    const realWrite = client.writeFile.bind(client)
    let first = true
    ;(client as { writeFile: GitHubClient['writeFile'] }).writeFile = async (...args) => {
      if (first) {
        first = false
        files['projects/hub-app/tasks/hub-aaaaa.md'] = 'cizí'
      }
      return realWrite(...args)
    }
    const created = await createItem(
      client,
      PROJECT,
      { kind: 'task', title: 'X' },
      options('hub-aaaaa', 'hub-bbbbb'),
    )
    expect(created.id).toBe('hub-bbbbb')
    expect(files['projects/hub-app/tasks/hub-aaaaa.md']).toBe('cizí')
    expect(writes.map((w) => w.message)).toEqual(['hub-bbbbb: založeno'])
    expect(parseItem(files[created.path]!).fields.id).toBe('hub-bbbbb')
  })

  it(`po ${MAX_CREATE_ATTEMPTS} konfliktech to vzdá`, async () => {
    const { client, writes } = hub()
    let calls = 0
    ;(client as { writeFile: GitHubClient['writeFile'] }).writeFile = async () => {
      calls++
      throw new GitHubError('conflict', 422, '"sha" wasn\'t supplied.')
    }
    await expect(
      createItem(client, PROJECT, { kind: 'task', title: 'X' }, { date: '2026-11-30' }),
    ).rejects.toThrow('nepodařilo založit')
    expect(calls).toBe(MAX_CREATE_ATTEMPTS)
    expect(writes).toEqual([])
  })

  it('jiná chyba zápisu se neopakuje', async () => {
    const { client } = hub()
    let calls = 0
    ;(client as { writeFile: GitHubClient['writeFile'] }).writeFile = async () => {
      calls++
      throw new GitHubError('forbidden', 403)
    }
    await expect(
      createItem(client, PROJECT, { kind: 'task', title: 'X' }, { date: '2026-11-30' }),
    ).rejects.toMatchObject({ kind: 'forbidden' })
    expect(calls).toBe(1)
  })

  it('odmítne rodiče mimo pravidla, prázdný název a projekt bez klíče', async () => {
    const { client, writes } = hub()
    const date = { date: '2026-11-30' }
    await expect(
      createItem(
        client,
        PROJECT,
        { kind: 'story', title: 'S', parent: { id: 'hub-sssss', kind: 'story' } },
        date,
      ),
    ).rejects.toThrow('nemůže patřit pod')
    await expect(createItem(client, PROJECT, { kind: 'task', title: '  ' }, date)).rejects.toThrow(
      'Napiš název',
    )
    await expect(
      createItem(client, { ...PROJECT, key: '' }, { kind: 'task', title: 'X' }, date),
    ).rejects.toThrow('key')
    expect(writes).toEqual([])
  })

  it('chybějící šablona dá srozumitelnou chybu', async () => {
    const files: HubFiles = {}
    const client = fakeHubClient(files)
    await expect(loadTemplate(client, 'task')).rejects.toThrow('chybí šablona templates/task.md')
    // Chyba se nekešuje, po doplnění šablony to projde.
    files['templates/task.md'] = templateTask
    expect(await loadTemplate(client, 'task')).toBe(templateTask)
  })
})
