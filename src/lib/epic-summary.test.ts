import { describe, expect, it } from 'vitest'
import type { ItemKind } from './detail'
import { summarizeEpics, summarizeTasks } from './epic-summary'
import { buildHierarchy, type HierarchyItem } from './hierarchy'

function item(kind: ItemKind, id: string, over: Partial<HierarchyItem> = {}): HierarchyItem {
  return {
    kind,
    id,
    title: id,
    status: 'todo',
    priority: 'medium',
    assignee: '',
    blocked: '',
    created: '2026-11-29',
    path: `${id}.md`,
    parent: '',
    ...over,
  }
}

describe('summarizeTasks', () => {
  it('postup bez cancelled, počty v pořadí workflow a neznámé stavy na konci', () => {
    const summary = summarizeTasks([
      item('task', 'a', { status: 'done' }),
      item('task', 'b', { status: 'cancelled' }),
      item('task', 'c', { status: 'todo' }),
      item('task', 'd', { status: 'done' }),
      item('task', 'e', { status: 'zaseknuto' }),
    ])
    expect(summary.progress).toEqual({ done: 2, total: 4 })
    expect(summary.counts).toEqual([
      { status: 'todo', count: 1 },
      { status: 'done', count: 2 },
      { status: 'cancelled', count: 1 },
      { status: 'zaseknuto', count: 1 },
    ])
  })

  it('prázdný seznam', () => {
    expect(summarizeTasks([])).toEqual({ progress: { done: 0, total: 0 }, counts: [] })
  })
})

describe('summarizeEpics', () => {
  const h = buildHierarchy([
    item('epic', 'e-low', { priority: 'low' }),
    item('epic', 'e-high', { priority: 'high' }),
    item('story', 's', { parent: 'e-high' }),
    item('story', 's-free'),
    item('task', 't1', { parent: 's', status: 'done' }),
    item('task', 't2', { parent: 'e-high' }),
    item('task', 't3', { parent: 's', status: 'cancelled' }),
    item('task', 't-free'),
    item('task', 't-free-story', { parent: 's-free', status: 'done' }),
    item('task', 't-bad', { parent: 'nikde' }),
  ])
  const data = summarizeEpics(h)

  it('Epicy podle priority s postupem všech Tasků včetně Story', () => {
    expect(data.epics.map((e) => e.epic.id)).toEqual(['e-high', 'e-low'])
    expect(data.epics[0]!.progress).toEqual({ done: 1, total: 2 })
    expect(data.epics[1]!.progress).toEqual({ done: 0, total: 0 })
  })

  it('Bez Epicu zahrne Tasky bez rodiče, pod Story bez Epicu i s neplatným rodičem', () => {
    expect(data.noEpic.progress).toEqual({ done: 1, total: 3 })
  })
})
