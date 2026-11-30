/**
 * Filtry a hledání na nástěnce. Hodnoty uvnitř jednoho filtru se spojují
 * jako NEBO, různé filtry a hledání jako A. Filtr Epicu a Story je zvlášť
 * (`parent` v URL) a omezuje položky ještě před těmito filtry.
 */
import type { HierarchyItem } from './hierarchy'
import { toPriority, type Priority } from './board'

export interface BoardFilters {
  priority: Priority[]
  label: string[]
  assignee: string[]
  /** Hledání v názvu a ID. */
  q: string
}

export const EMPTY_FILTERS: BoardFilters = { priority: [], label: [], assignee: [], q: '' }

/** Hodnota filtru assignee pro položky bez přiřazení. */
export const NO_ASSIGNEE = 'none'

/** Malá písmena bez diakritiky, aby „Nastenka“ našlo „Nástěnka“. */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function matchesFilters(item: HierarchyItem, filters: BoardFilters): boolean {
  if (filters.priority.length && !filters.priority.includes(item.priority)) return false
  if (filters.label.length) {
    const labels = (item.labels ?? []).map(normalizeText)
    if (!filters.label.some((l) => labels.includes(normalizeText(l)))) return false
  }
  if (filters.assignee.length) {
    const who = item.assignee || NO_ASSIGNEE
    if (!filters.assignee.includes(who)) return false
  }
  const q = normalizeText(filters.q.trim())
  if (q && !normalizeText(`${item.id} ${item.title}`).includes(q)) return false
  return true
}

export function applyFilters<T extends HierarchyItem>(items: T[], filters: BoardFilters): T[] {
  return activeFilterCount(filters) ? items.filter((i) => matchesFilters(i, filters)) : items
}

/** Počet použitých filtrů; neprázdné hledání se počítá jako jeden. */
export function activeFilterCount(filters: BoardFilters): number {
  return (
    (filters.priority.length ? 1 : 0) +
    (filters.label.length ? 1 : 0) +
    (filters.assignee.length ? 1 : 0) +
    (filters.q.trim() ? 1 : 0)
  )
}

const PRIORITIES: readonly string[] = ['high', 'medium', 'low']

function uniq(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))]
}

/** Přečte filtry z parametrů URL; neplatné hodnoty ignoruje. */
export function filtersFromParams(params: URLSearchParams): BoardFilters {
  const list = (key: string) => uniq(params.getAll(key).flatMap((v) => v.split(',')))
  return {
    priority: list('priority')
      .filter((p): p is Priority => PRIORITIES.includes(p))
      .map(toPriority),
    label: list('label'),
    assignee: list('assignee'),
    q: (params.get('q') ?? '').trim(),
  }
}

/** Zapíše jen neprázdné filtry; hodnoty se v jednom parametru dělí čárkou. */
export function filtersToParams(filters: BoardFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.priority.length) params.set('priority', filters.priority.join(','))
  if (filters.label.length) params.set('label', filters.label.join(','))
  if (filters.assignee.length) params.set('assignee', filters.assignee.join(','))
  if (filters.q.trim()) params.set('q', filters.q.trim())
  return params
}
