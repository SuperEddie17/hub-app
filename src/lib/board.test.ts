import { describe, expect, it } from 'vitest'
import { GitHubError, type GitHubClient } from './github'
import { buildColumns, loadTasks, toTaskCard, type TaskCard } from './board'
import { fakeHubClient } from '../app/test-utils'
import taskWithPlan from './__fixtures__/task-with-plan.md?raw'

function task(id: string, fields: string): string {
  return `---\nid: ${id}\ntitle: Task ${id}\n${fields}\n---\n# Task ${id}\n`
}

function card(over: Partial<TaskCard>): TaskCard {
  return {
    id: 'x',
    title: 'X',
    status: 'todo',
    priority: 'medium',
    assignee: '',
    blocked: '',
    created: '2026-11-29',
    path: '',
    ...over,
  }
}

describe('toTaskCard', () => {
  it('přečte reálný task z hubu', () => {
    expect(toTaskCard(taskWithPlan, 'p/hub-gjqt4.md', 'hub-gjqt4')).toEqual({
      id: 'hub-gjqt4',
      title: 'Kostra aplikace a nasazení na GitHub Pages',
      status: 'review',
      priority: 'high',
      assignee: 'agent:claude-code',
      blocked: '',
      created: '2026-11-29',
      path: 'p/hub-gjqt4.md',
    })
  })

  it('doplní výchozí hodnoty', () => {
    const c = toTaskCard('# Jen nadpis\n', 'p/abc.md', 'abc')
    expect(c).toMatchObject({
      id: 'abc',
      title: 'Jen nadpis',
      status: 'refinement',
      priority: 'medium',
    })
  })
})

describe('loadTasks', () => {
  it('načte jen .md soubory ze složky tasks projektu', async () => {
    const client = fakeHubClient({
      'projects/hub-app/tasks/hub-aaaaa.md': task('hub-aaaaa', 'status: todo'),
      'projects/hub-app/tasks/hub-bbbbb.md': task('hub-bbbbb', 'status: done\nblocked: čeká'),
      'projects/hub-app/tasks/poznamka.txt': 'x',
      'projects/hub-app/stories/hub-ccccc.md': task('hub-ccccc', 'status: todo'),
      'projects/me/tasks/me-ddddd.md': task('me-ddddd', 'status: todo'),
    })
    const tasks = await loadTasks(client, 'hub-app')
    expect(tasks.map((t) => [t.id, t.status, t.blocked]).sort()).toEqual([
      ['hub-aaaaa', 'todo', ''],
      ['hub-bbbbb', 'done', 'čeká'],
    ])
  })

  it('projekt bez složky tasks má prázdnou nástěnku', async () => {
    const client = fakeHubClient({ 'projects/hub-app/PROJECT.md': '---\n---\n' })
    expect(await loadTasks(client, 'hub-app')).toEqual([])
  })

  it('jiné chyby propustí', async () => {
    const client = {
      listDir: async () => {
        throw new GitHubError('network')
      },
    } as unknown as GitHubClient
    await expect(loadTasks(client, 'x')).rejects.toMatchObject({ kind: 'network' })
  })
})

describe('buildColumns', () => {
  it('má sloupce v pořadí workflow a cancelled jen na přání', () => {
    expect(buildColumns([], { showCancelled: false }).map((c) => c.status)).toEqual([
      'refinement',
      'todo',
      'in-progress',
      'review',
      'testing',
      'done',
    ])
    const all = buildColumns([], { showCancelled: true })
    expect(all.map((c) => c.title)).toEqual([
      'Refinement',
      'ToDo',
      'In Progress',
      'Waiting for Review',
      'Testing',
      'Done',
      'Cancelled',
    ])
  })

  it('rozřadí tasky a skryje zrušené', () => {
    const tasks = [
      card({ id: 'a', status: 'todo' }),
      card({ id: 'b', status: 'cancelled' }),
      card({ id: 'c', status: 'in-progress' }),
    ]
    const hidden = buildColumns(tasks, { showCancelled: false })
    expect(hidden.flatMap((c) => c.tasks.map((t) => t.id))).toEqual(['a', 'c'])
    const shown = buildColumns(tasks, { showCancelled: true })
    expect(shown.find((c) => c.status === 'cancelled')!.tasks.map((t) => t.id)).toEqual(['b'])
  })

  it('řadí podle priority, pak podle data založení', () => {
    const tasks = [
      card({ id: 'low', priority: 'low', created: '2026-01-01' }),
      card({ id: 'med-new', priority: 'medium', created: '2026-11-29' }),
      card({ id: 'med-old', priority: 'medium', created: '2026-11-01' }),
      card({ id: 'high', priority: 'high', created: '2026-12-01' }),
    ]
    const todo = buildColumns(tasks, { showCancelled: false }).find((c) => c.status === 'todo')!
    expect(todo.tasks.map((t) => t.id)).toEqual(['high', 'med-old', 'med-new', 'low'])
  })

  it('neznámý stav dostane vlastní sloupec na konci', () => {
    const columns = buildColumns([card({ id: 'z', status: 'waiting' })], { showCancelled: false })
    const last = columns[columns.length - 1]!
    expect(last).toMatchObject({ status: 'waiting', title: 'Neznámý stav: waiting' })
    expect(last.tasks.map((t) => t.id)).toEqual(['z'])
  })
})
