import { describe, expect, it, vi } from 'vitest'
import type { ItemKind } from './detail'
import { GitHubError, type GitHubClient } from './github'
import {
  buildHierarchy,
  descendantTasks,
  epicOf,
  filterTree,
  groupByStory,
  loadHierarchy,
  loadHierarchyItems,
  parentOptions,
  subtree,
  tasksUnder,
  type HierarchyItem,
  type TreeNode,
} from './hierarchy'
import { fakeHubClient } from '../app/test-utils'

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

function file(id: string, fields: string): string {
  return `---\nid: ${id}\ntitle: Položka ${id}\n${fields}\n---\n# Položka ${id}\n`
}

/** Strom jako vnořená pole ID pro čitelné porovnání. */
function shape(nodes: TreeNode[]): unknown[] {
  return nodes.map((n) => (n.children.length ? [n.item.id, shape(n.children)] : n.item.id))
}

describe('Bug v hierarchii', () => {
  it('je list pod Epicem nebo Story a počítá se do postupu', () => {
    const h = buildHierarchy([
      item('epic', 'e1'),
      item('story', 's1', { parent: 'e1' }),
      item('bug', 'b-story', { parent: 's1', status: 'done' }),
      item('bug', 'b-epic', { parent: 'e1' }),
      item('bug', 'b-free'),
    ])
    expect(shape(h.roots)).toEqual([['e1', [['s1', ['b-story']], 'b-epic']], 'b-free'])
    expect(h.byId.get('e1')!.taskProgress).toEqual({ done: 1, total: 2 })
    expect(h.byId.get('b-free')!.progress).toBeNull()
    expect(tasksUnder(h, 'b-free')).toBeNull()
  })

  it('Bug pod Taskem nebo pod Bugem má neplatného rodiče', () => {
    const h = buildHierarchy([
      item('task', 't1'),
      item('bug', 'b1'),
      item('bug', 'b-under-task', { parent: 't1' }),
      item('bug', 'b-under-bug', { parent: 'b1' }),
    ])
    expect(h.byId.get('b-under-task')!.parentIssue?.reason).toBe('wrong-kind')
    expect(h.byId.get('b-under-bug')!.parentIssue?.reason).toBe('wrong-kind')
  })

  it('Bug se seskupí pod Story jako Task', () => {
    const h = buildHierarchy([item('story', 's1'), item('bug', 'b1', { parent: 's1' })])
    const { groups, rest } = groupByStory([item('bug', 'b1', { parent: 's1' })], h)
    expect(groups.map((g) => [g.story.id, g.tasks.map((t) => t.id)])).toEqual([['s1', ['b1']]])
    expect(rest).toEqual([])
  })
})

describe('buildHierarchy', () => {
  it('sestaví Epic → Story → Task a položky bez rodiče dá na nejvyšší úroveň', () => {
    const h = buildHierarchy([
      item('task', 't-story', { parent: 's1' }),
      item('task', 't-epic', { parent: 'e1' }),
      item('task', 't-free'),
      item('story', 's1', { parent: 'e1' }),
      item('story', 's-free'),
      item('epic', 'e1'),
    ])
    expect(shape(h.roots)).toEqual([['e1', [['s1', ['t-story']], 't-epic']], 's-free', 't-free'])
    expect(h.byId.size).toBe(6)
    expect([...h.byId.values()].every((n) => n.parentIssue === null)).toBe(true)
  })

  it('řadí podle priority a data založení, Story před Tasky', () => {
    const h = buildHierarchy([
      item('task', 't-low', { parent: 'e', priority: 'low' }),
      item('task', 't-high', { parent: 'e', priority: 'high' }),
      item('story', 's-new', { parent: 'e', created: '2026-12-01' }),
      item('story', 's-old', { parent: 'e', created: '2026-11-01' }),
      item('epic', 'e'),
    ])
    expect(shape(h.roots)).toEqual([['e', ['s-old', 's-new', 't-high', 't-low']]])
  })

  it('neplatný parent položku neztratí a označí ji', () => {
    const h = buildHierarchy([
      item('epic', 'e1'),
      item('epic', 'e2', { parent: 'e1' }),
      item('story', 's1', { parent: 'e1' }),
      item('story', 's2', { parent: 's1' }),
      item('story', 's3', { parent: 's3' }),
      item('task', 't1', { parent: 'hub-zzzzz' }),
      item('task', 't2', { parent: 't1' }),
      item('story', 's4', { parent: 't1' }),
    ])
    expect(shape(h.roots)).toEqual([['e1', ['s1']], 'e2', 's2', 's3', 's4', 't1', 't2'])
    const issue = (id: string) => h.byId.get(id)!.parentIssue
    expect(issue('t1')).toEqual({
      parent: 'hub-zzzzz',
      reason: 'not-found',
      message: 'Rodič hub-zzzzz v projektu neexistuje.',
    })
    expect(issue('e2')).toMatchObject({
      reason: 'wrong-kind',
      message: 'Epic nemá mít rodiče (e1).',
    })
    expect(issue('s2')).toMatchObject({
      reason: 'wrong-kind',
      message: 'Story nesmí být pod Story (s1).',
    })
    expect(issue('s3')).toMatchObject({ reason: 'wrong-kind' })
    expect(issue('t2')).toMatchObject({
      reason: 'wrong-kind',
      message: 'Task nesmí být pod Task (t1).',
    })
    expect(issue('s4')).toMatchObject({ reason: 'wrong-kind' })
    expect(issue('s1')).toBeNull()
  })

  it('počítá postup bez zrušených dětí', () => {
    const h = buildHierarchy([
      item('epic', 'e'),
      item('story', 's', { parent: 'e', status: 'done' }),
      item('story', 's-x', { parent: 'e', status: 'cancelled' }),
      item('task', 't1', { parent: 's', status: 'done' }),
      item('task', 't2', { parent: 's', status: 'done' }),
      item('task', 't3', { parent: 's', status: 'cancelled' }),
      item('task', 't4', { parent: 'e', status: 'in-progress' }),
      item('task', 't5', { parent: 's-x', status: 'done' }),
    ])
    const node = (id: string) => h.byId.get(id)!
    expect(node('s').progress).toEqual({ done: 2, total: 2 })
    expect(node('e').progress).toEqual({ done: 1, total: 2 })
    // Tasky pod zrušenou Story se do postupu Epicu počítají podle svého stavu.
    expect(node('e').taskProgress).toEqual({ done: 3, total: 4 })
    expect(node('t1').progress).toBeNull()
    expect(node('t1').taskProgress).toBeNull()
  })

  it('prázdný Epic má postup 0 / 0', () => {
    const h = buildHierarchy([item('epic', 'e')])
    expect(h.byId.get('e')!.progress).toEqual({ done: 0, total: 0 })
  })

  it('duplicitní ID nechá obě položky ve stromu', () => {
    const h = buildHierarchy([item('task', 'x'), item('story', 'x')])
    expect(h.roots.map((n) => n.item.kind)).toEqual(['story', 'task'])
    expect(h.byId.get('x')!.item.kind).toBe('story')
  })
})

describe('descendantTasks a epicOf', () => {
  const h = buildHierarchy([
    item('epic', 'e'),
    item('story', 's', { parent: 'e' }),
    item('story', 's-free'),
    item('task', 't-s', { parent: 's' }),
    item('task', 't-e', { parent: 'e' }),
    item('task', 't-free'),
    item('task', 't-free-story', { parent: 's-free' }),
    item('task', 't-bad', { parent: 'nikde' }),
  ])

  it('najde všechny Tasky pod Epicem', () => {
    expect(descendantTasks(h.byId.get('e')!).map((t) => t.id)).toEqual(['t-s', 't-e'])
  })

  it('dohledá Epic přímo i přes Story', () => {
    expect(epicOf(h, 't-s')?.id).toBe('e')
    expect(epicOf(h, 't-e')?.id).toBe('e')
    expect(epicOf(h, 's')?.id).toBe('e')
    expect(epicOf(h, 'e')?.id).toBe('e')
  })

  it('bez Epicu vrátí null', () => {
    expect(epicOf(h, 't-free')).toBeNull()
    expect(epicOf(h, 't-free-story')).toBeNull()
    expect(epicOf(h, 't-bad')).toBeNull()
    expect(epicOf(h, 'neexistuje')).toBeNull()
  })
})

describe('parentOptions a tasksUnder', () => {
  const h = buildHierarchy([
    item('epic', 'e2', { priority: 'low', title: 'Druhý' }),
    item('epic', 'e1', { priority: 'high', title: 'První' }),
    item('story', 's1', { parent: 'e1', title: 'Story v Epicu' }),
    item('story', 's-free', { title: 'Volná' }),
    item('story', 's-bad', { parent: 'nikde' }),
    item('task', 't1', { parent: 's1' }),
    item('task', 't2', { parent: 'e1' }),
    item('task', 't3', { parent: 's-free' }),
  ])

  it('nabídne Epicy s jejich Story a pak Story bez Epicu', () => {
    expect(parentOptions(h).map((o) => [o.id, o.kind, o.depth])).toEqual([
      ['e1', 'epic', 0],
      ['s1', 'story', 1],
      ['e2', 'epic', 0],
      ['s-bad', 'story', 0],
      ['s-free', 'story', 0],
    ])
    expect(parentOptions(h)[0]!.title).toBe('První')
  })

  it('Epic vrátí i Tasky svých Story, Story jen své', () => {
    expect(tasksUnder(h, 'e1')!.map((t) => t.id)).toEqual(['t1', 't2'])
    expect(tasksUnder(h, 's1')!.map((t) => t.id)).toEqual(['t1'])
    expect(tasksUnder(h, 'e2')).toEqual([])
  })

  it('Task a neznámé ID vrátí null', () => {
    expect(tasksUnder(h, 't1')).toBeNull()
    expect(tasksUnder(h, 'nikde')).toBeNull()
  })
})

describe('filterTree', () => {
  const h = buildHierarchy([
    item('epic', 'e-done', { status: 'done' }),
    item('epic', 'e-open-child', { status: 'done' }),
    item('story', 's', { parent: 'e-open-child', status: 'cancelled' }),
    item('task', 't-open', { parent: 's' }),
    item('task', 't-done', { parent: 's', status: 'done' }),
    item('task', 't-free-cancelled', { status: 'cancelled' }),
    item('task', 't-free'),
  ])

  it('bez skrývání vrátí strom beze změny', () => {
    expect(filterTree(h.roots, { hideClosed: false })).toBe(h.roots)
  })

  it('skryje hotové a zrušené, rodiče otevřených nechá', () => {
    const tree = filterTree(h.roots, { hideClosed: true })
    expect(shape(tree)).toEqual([['e-open-child', [['s', ['t-open']]]], 't-free'])
    // Postup se počítá dál ze všech dětí a původní strom zůstane.
    expect(tree[0]!.children[0]!.progress).toEqual({ done: 1, total: 2 })
    expect(shape(h.byId.get('s')!.children)).toEqual(['t-done', 't-open'])
  })
})

describe('loadHierarchyItems', () => {
  it('načte Epicy, Story a Tasky projektu s typem a rodičem', async () => {
    const client = fakeHubClient({
      'projects/hub-app/epics/hub-eeeee.md': file('hub-eeeee', 'status: todo'),
      'projects/hub-app/stories/hub-sssss.md': file('hub-sssss', 'parent: hub-eeeee'),
      'projects/hub-app/tasks/hub-ttttt.md': file('hub-ttttt', 'parent: hub-sssss\nstatus: done'),
      'projects/hub-app/tasks/README.txt': 'x',
      'projects/me/tasks/me-aaaaa.md': file('me-aaaaa', ''),
    })
    const items = await loadHierarchyItems(client, 'hub-app')
    expect(items.map((i) => [i.kind, i.id, i.parent, i.status])).toEqual([
      ['epic', 'hub-eeeee', '', 'todo'],
      ['story', 'hub-sssss', 'hub-eeeee', 'refinement'],
      ['task', 'hub-ttttt', 'hub-sssss', 'done'],
    ])
    const h = await loadHierarchy(client, 'hub-app')
    expect(shape(h.roots)).toEqual([['hub-eeeee', [['hub-sssss', ['hub-ttttt']]]]])
  })

  it('chybějící složka znamená prázdný seznam', async () => {
    const client = fakeHubClient({
      'projects/hub-app/tasks/hub-ttttt.md': file('hub-ttttt', ''),
    })
    const items = await loadHierarchyItems(client, 'hub-app')
    expect(items.map((i) => i.id)).toEqual(['hub-ttttt'])
  })

  it('složky načítá paralelně', async () => {
    const pending: string[] = []
    const resolvers: (() => void)[] = []
    const client = {
      listDir: (path: string) => {
        pending.push(path)
        return new Promise((_, reject) =>
          resolvers.push(() => reject(new GitHubError('not-found', 404))),
        )
      },
    } as unknown as GitHubClient
    const result = loadHierarchyItems(client, 'hub-app')
    await vi.waitFor(() => expect(pending).toHaveLength(4))
    expect(pending.sort()).toEqual([
      'projects/hub-app/bugs',
      'projects/hub-app/epics',
      'projects/hub-app/stories',
      'projects/hub-app/tasks',
    ])
    resolvers.forEach((r) => r())
    expect(await result).toEqual([])
  })

  it('jiné chyby propustí', async () => {
    const client = {
      listDir: async () => {
        throw new GitHubError('network')
      },
    } as unknown as GitHubClient
    await expect(loadHierarchyItems(client, 'x')).rejects.toMatchObject({ kind: 'network' })
  })
})

describe('groupByStory', () => {
  const hierarchy = buildHierarchy([
    item('epic', 'hub-e1'),
    item('story', 'hub-s1', { parent: 'hub-e1' }),
    item('story', 'hub-s2'),
    item('task', 'hub-t1', { parent: 'hub-s2' }),
    item('task', 'hub-t2', { parent: 'hub-s1' }),
    item('task', 'hub-t3', { parent: 'hub-s2' }),
    item('task', 'hub-t4', { parent: 'hub-e1' }),
    item('task', 'hub-t5'),
    item('task', 'hub-t6', { parent: 'hub-nikde' }),
  ])
  const pick = (...ids: string[]) => ids.map((id) => hierarchy.byId.get(id)!.item)

  it('seskupí Tasky podle Story v pořadí prvního výskytu a drží pořadí uvnitř', () => {
    const { groups, rest } = groupByStory(pick('hub-t3', 'hub-t2', 'hub-t1'), hierarchy)
    expect(groups.map((g) => [g.story.id, g.tasks.map((t) => t.id)])).toEqual([
      ['hub-s2', ['hub-t3', 'hub-t1']],
      ['hub-s1', ['hub-t2']],
    ])
    expect(rest).toEqual([])
  })

  it('Task bez Story, pod Epicem nebo s neplatným rodičem, Epic i Story zůstanou mimo skupiny', () => {
    const items = pick('hub-t4', 'hub-t5', 'hub-t6', 'hub-e1', 'hub-s1', 'hub-t2')
    const { groups, rest } = groupByStory(items, hierarchy)
    expect(groups.map((g) => g.story.id)).toEqual(['hub-s1'])
    expect(rest.map((i) => i.id)).toEqual(['hub-t4', 'hub-t5', 'hub-t6', 'hub-e1', 'hub-s1'])
  })

  it('prázdný vstup nedá žádné skupiny', () => {
    expect(groupByStory([], hierarchy)).toEqual({ groups: [], rest: [] })
  })
})

describe('subtree', () => {
  const h = buildHierarchy([
    item('epic', 'e'),
    item('story', 's1', { parent: 'e' }),
    item('story', 's2', { parent: 'e', status: 'cancelled' }),
    item('task', 't1', { parent: 's1', status: 'done' }),
    item('bug', 'b1', { parent: 's1' }),
    item('task', 't2', { parent: 's1', status: 'cancelled' }),
    item('task', 't3', { parent: 's2' }),
    item('task', 't4', { parent: 'e' }),
  ])

  it('Epic: Story s Tasky/Bugy a Tasky přímo pod Epicem', () => {
    expect(shape(subtree(h, 'e', { hideCancelled: false }))).toEqual([
      ['s1', ['t1', 't2', 'b1']],
      ['s2', ['t3']],
      't4',
    ])
  })

  it('Story: její Tasky/Bugy', () => {
    expect(shape(subtree(h, 's1', { hideCancelled: false }))).toEqual(['t1', 't2', 'b1'])
  })

  it('uzel nese postup přímých dětí bez zrušených', () => {
    const s1 = subtree(h, 'e', { hideCancelled: false })[0]
    expect(s1.item.id).toBe('s1')
    expect(s1.progress).toEqual({ done: 1, total: 2 })
  })

  it('hideCancelled vynechá zrušené i s podstromem a nemění postup', () => {
    const nodes = subtree(h, 'e', { hideCancelled: true })
    expect(shape(nodes)).toEqual([['s1', ['t1', 'b1']], 't4'])
    expect(nodes[0].progress).toEqual({ done: 1, total: 2 })
    expect(shape(subtree(h, 'e', { hideCancelled: false }))).toHaveLength(3)
  })

  it('neznámé ID, Task a Bug vrátí prázdný výsledek', () => {
    for (const id of ['nope', 't1', 'b1']) {
      expect(subtree(h, id, { hideCancelled: false })).toEqual([])
    }
  })
})
