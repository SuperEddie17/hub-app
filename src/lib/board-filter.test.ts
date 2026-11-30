import { describe, expect, it } from 'vitest'
import { buildColumns } from './board'
import {
  activeFilterCount,
  applyFilters,
  EMPTY_FILTERS,
  filtersFromParams,
  filtersToParams,
  NO_ASSIGNEE,
  normalizeText,
  type BoardFilters,
} from './board-filter'
import { toHierarchyItem, type HierarchyItem } from './hierarchy'

function item(id: string, over: Partial<HierarchyItem> = {}): HierarchyItem {
  return {
    kind: 'task',
    id,
    title: `Task ${id}`,
    status: 'todo',
    priority: 'medium',
    assignee: '',
    blocked: '',
    created: '2026-11-29',
    path: `${id}.md`,
    parent: '',
    labels: [],
    ...over,
  }
}

const f = (over: Partial<BoardFilters>): BoardFilters => ({ ...EMPTY_FILTERS, ...over })
const ids = (items: HierarchyItem[]) => items.map((i) => i.id)

const items = [
  item('a', { priority: 'high', labels: ['ui'], assignee: 'agent:claude-code', title: 'Nástěnka' }),
  item('b', { priority: 'low', labels: ['api', 'ui'], assignee: 'me' }),
  item('c', { priority: 'low', labels: [] }),
]

describe('toHierarchyItem labels', () => {
  it('přečte labels z hlavičky', () => {
    const it = toHierarchyItem('task', '---\nid: x\nlabels: [ui, api]\n---\n# X\n', 'x.md', 'x')
    expect(it.labels).toEqual(['ui', 'api'])
  })
})

describe('applyFilters', () => {
  it('bez filtrů vrátí vše', () => {
    expect(ids(applyFilters(items, EMPTY_FILTERS))).toEqual(['a', 'b', 'c'])
  })
  it('filtruje podle priority, labelu a assignee', () => {
    expect(ids(applyFilters(items, f({ priority: ['low'] })))).toEqual(['b', 'c'])
    expect(ids(applyFilters(items, f({ label: ['ui'] })))).toEqual(['a', 'b'])
    expect(ids(applyFilters(items, f({ assignee: ['me'] })))).toEqual(['b'])
    expect(ids(applyFilters(items, f({ assignee: [NO_ASSIGNEE] })))).toEqual(['c'])
  })
  it('hodnoty jednoho filtru jsou NEBO, různé filtry A', () => {
    expect(ids(applyFilters(items, f({ priority: ['high', 'low'] })))).toEqual(['a', 'b', 'c'])
    expect(ids(applyFilters(items, f({ priority: ['low'], label: ['ui'] })))).toEqual(['b'])
    expect(
      ids(applyFilters(items, f({ label: ['api'], assignee: ['agent:claude-code'] }))),
    ).toEqual([])
  })
  it('hledá v názvu a ID bez ohledu na velikost písmen a diakritiku', () => {
    expect(ids(applyFilters(items, f({ q: 'nastenka' })))).toEqual(['a'])
    expect(ids(applyFilters(items, f({ q: 'TASK B' })))).toEqual(['b'])
    expect(ids(applyFilters(items, f({ q: ' b ' })))).toEqual(['b'])
  })
  it('počty ve sloupcích odpovídají vyfiltrovaným kartám', () => {
    const cols = buildColumns(applyFilters(items, f({ priority: ['low'] })), {
      showCancelled: false,
    })
    expect(cols.find((c) => c.status === 'todo')?.tasks).toHaveLength(2)
    expect(cols.reduce((n, c) => n + c.tasks.length, 0)).toBe(2)
  })
})

describe('URL parametry', () => {
  it('převede filtry tam a zpět', () => {
    const filters = f({ priority: ['high', 'low'], label: ['ui'], assignee: ['me'], q: 'něco' })
    const params = filtersToParams(filters)
    expect(params.toString()).toBe('priority=high%2Clow&label=ui&assignee=me&q=n%C4%9Bco')
    expect(filtersFromParams(params)).toEqual(filters)
  })
  it('prázdné filtry nedají žádné parametry', () => {
    expect(filtersToParams(EMPTY_FILTERS).toString()).toBe('')
  })
  it('ignoruje neplatné priority a duplicity', () => {
    const p = new URLSearchParams('priority=high,urgent,high&label=ui&label=ui,%20&q=%20%20')
    expect(filtersFromParams(p)).toEqual(f({ priority: ['high'], label: ['ui'] }))
  })
})

describe('pomocné funkce', () => {
  it('normalizeText odstraní diakritiku', () => {
    expect(normalizeText('Řešení ČÁST')).toBe('reseni cast')
  })
  it('activeFilterCount počítá použité filtry', () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0)
    expect(activeFilterCount(f({ priority: ['low'], q: 'x' }))).toBe(2)
    expect(activeFilterCount(f({ q: '  ' }))).toBe(0)
  })
})
