/** Souhrn Epiců projektu pro přehled Epiců (postup a počty Tasků podle stavu). */
import { compareTasks, TASK_STATUSES } from './board'
import { isWorkItem } from './detail'
import {
  descendantTasks,
  epicOf,
  type Hierarchy,
  type HierarchyItem,
  type Progress,
} from './hierarchy'

export interface StatusCount {
  status: string
  count: number
}

export interface TaskSummary {
  /** Hotové / všechny Tasky kromě `cancelled`. */
  progress: Progress
  /** Nenulové počty Tasků podle stavu v pořadí workflow, neznámé stavy na konci. */
  counts: StatusCount[]
}

export interface EpicSummary extends TaskSummary {
  epic: HierarchyItem
}

export interface EpicOverviewData {
  epics: EpicSummary[]
  /** Tasky bez Epicu (ani přes Story). */
  noEpic: TaskSummary
}

export function summarizeTasks(tasks: HierarchyItem[]): TaskSummary {
  const counted = tasks.filter((t) => t.status !== 'cancelled')
  const byStatus = new Map<string, number>()
  for (const task of tasks) byStatus.set(task.status, (byStatus.get(task.status) ?? 0) + 1)
  const known: readonly string[] = TASK_STATUSES
  const order = [...known, ...[...byStatus.keys()].filter((s) => !known.includes(s)).sort()]
  return {
    progress: { done: counted.filter((t) => t.status === 'done').length, total: counted.length },
    counts: order
      .map((status) => ({ status, count: byStatus.get(status) ?? 0 }))
      .filter((c) => c.count > 0),
  }
}

export function summarizeEpics(hierarchy: Hierarchy): EpicOverviewData {
  const nodes = [...hierarchy.byId.values()]
  const epics = nodes
    .filter((n) => n.item.kind === 'epic')
    .sort((a, b) => compareTasks(a.item, b.item))
    .map((node) => ({ epic: node.item, ...summarizeTasks(descendantTasks(node)) }))
  const loose = nodes
    .map((n) => n.item)
    .filter((item) => isWorkItem(item.kind) && !epicOf(hierarchy, item.id))
  return { epics, noEpic: summarizeTasks(loose) }
}
