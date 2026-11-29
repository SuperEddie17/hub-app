import { GitHubError, type GitHubClient } from './github'
import { parseItem } from './item'
import { PROJECTS_DIR } from './projects'

export type Priority = 'high' | 'medium' | 'low'

export interface TaskCard {
  id: string
  title: string
  /** Stav tak, jak je v souboru (i neznámý). */
  status: string
  priority: Priority
  assignee: string
  /** Důvod blokace, nebo `''`. */
  blocked: string
  created: string
  path: string
}

export interface Column<T extends TaskCard = TaskCard> {
  status: string
  title: string
  tasks: T[]
}

/** Stavy Tasku v pořadí workflow (README hubu). */
export const TASK_STATUSES = [
  'refinement',
  'todo',
  'in-progress',
  'review',
  'testing',
  'done',
  'cancelled',
] as const

export const STATUS_TITLES: Record<string, string> = {
  refinement: 'Refinement',
  todo: 'ToDo',
  'in-progress': 'In Progress',
  review: 'Waiting for Review',
  testing: 'Testing',
  done: 'Done',
  cancelled: 'Cancelled',
}

const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 }

export function toPriority(value: string | undefined): Priority {
  // Výchozí priorita je podle slovníku hubu `medium`.
  return value === 'high' || value === 'low' ? value : 'medium'
}

/** Načte všechny Tasky projektu z `projects/<slug>/tasks/*.md`. */
export function loadTasks(client: GitHubClient, slug: string): Promise<TaskCard[]> {
  return loadCards(client, `${PROJECTS_DIR}/${slug}/tasks`, toTaskCard)
}

/**
 * Načte všechny `.md` soubory ze složky položek. Soubory se čtou paralelně,
 * chybějící složka znamená prázdný seznam.
 */
export async function loadCards<T>(
  client: GitHubClient,
  dir: string,
  toCard: (content: string, path: string, fallbackId: string) => T,
): Promise<T[]> {
  let entries
  try {
    entries = await client.listDir(dir)
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'not-found') return []
    throw error
  }
  const files = entries.filter((e) => e.type === 'file' && e.name.endsWith('.md'))
  return Promise.all(
    files.map(async (file) => {
      const { content } = await client.readFile(file.path)
      return toCard(content, file.path, file.name.replace(/\.md$/, ''))
    }),
  )
}

export function toTaskCard(content: string, path: string, fallbackId: string): TaskCard {
  const { fields, heading } = parseItem(content)
  return {
    id: fields.id || fallbackId,
    title: fields.title || heading || fallbackId,
    status: fields.status || 'refinement',
    priority: toPriority(fields.priority),
    assignee: fields.assignee ?? '',
    blocked: fields.blocked ?? '',
    created: fields.created ?? '',
    path,
  }
}

export function compareTasks(a: TaskCard, b: TaskCard): number {
  return (
    PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
    a.created.localeCompare(b.created) ||
    a.id.localeCompare(b.id)
  )
}

/**
 * Rozřadí tasky do sloupců podle stavu v pořadí workflow. Sloupec `cancelled`
 * je jen se `showCancelled`. Tasky s neznámým stavem dostanou vlastní sloupce
 * na konci, aby z nástěnky nezmizely.
 */
export function buildColumns<T extends TaskCard>(
  tasks: T[],
  options: { showCancelled: boolean },
): Column<T>[] {
  const known: string[] = TASK_STATUSES.filter((s) => options.showCancelled || s !== 'cancelled')
  const unknown = [
    ...new Set(
      tasks.map((t) => t.status).filter((s) => !(TASK_STATUSES as readonly string[]).includes(s)),
    ),
  ].sort()
  return [...known, ...unknown].map((status) => ({
    status,
    title: STATUS_TITLES[status] ?? `Neznámý stav: ${status}`,
    tasks: tasks.filter((t) => t.status === status).sort(compareTasks),
  }))
}
