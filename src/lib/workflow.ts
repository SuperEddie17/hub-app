/**
 * Přechody mezi stavy, které aplikace nabízí Ownerovi. Pravidla odpovídají
 * workflow v README hubu (tabulka „Kdo do něj posouvá“).
 */
import { isWorkItem, type ItemKind } from './detail'
import { appendLog, parseItem, setField } from './item'

export type TransitionKind = 'normal' | 'release' | 'rework' | 'cancel'

export interface Transition {
  to: string
  kind: TransitionKind
  label: string
  /** Poznámka do Logu je povinná (rework: požadavky, zrušení: důvod). */
  requiresNote: boolean
}

const TASK: Record<string, string[]> = {
  refinement: ['todo', 'cancelled'],
  todo: ['in-progress', 'cancelled'],
  'in-progress': ['review', 'todo', 'done', 'cancelled'],
  review: ['testing', 'done', 'in-progress', 'cancelled'],
  testing: ['done', 'in-progress', 'cancelled'],
}

const STORY_EPIC: Record<string, string[]> = {
  refinement: ['todo', 'cancelled'],
  todo: ['in-progress', 'cancelled'],
  'in-progress': ['done', 'cancelled'],
}

const TITLES: Record<string, string> = {
  refinement: 'Refinement',
  todo: 'ToDo',
  'in-progress': 'In Progress',
  review: 'Waiting for Review',
  testing: 'Testing',
  done: 'Done',
  cancelled: 'Cancelled',
}

/** Povolené přechody pro položku podle jejího typu a hlavičky. */
export function allowedTransitions(kind: ItemKind, fields: Record<string, string>): Transition[] {
  const from = fields.status ?? ''
  const targets = (isWorkItem(kind) ? TASK : STORY_EPIC)[from] ?? []
  return targets
    .filter((to) => {
      if (!isWorkItem(kind) || to !== 'done') return true
      // Owner smí svůj vlastní task posunout z in-progress rovnou na done.
      if (from === 'in-progress') return fields.assignee === 'me'
      // Task bez kódu (bez PR) přeskočí testing.
      if (from === 'review') return !fields.pr
      return true
    })
    .map((to) => describe(kind, from, to))
}

function describe(kind: ItemKind, from: string, to: string): Transition {
  if (to === 'cancelled') {
    return { to, kind: 'cancel', label: 'Zrušit', requiresNote: true }
  }
  if (isWorkItem(kind) && from === 'in-progress' && to === 'todo') {
    return { to, kind: 'release', label: 'Uvolnit Claim → ToDo', requiresNote: false }
  }
  if (isWorkItem(kind) && (from === 'review' || from === 'testing') && to === 'in-progress') {
    return { to, kind: 'rework', label: 'Rework → In Progress', requiresNote: true }
  }
  return { to, kind: 'normal', label: `→ ${TITLES[to] ?? to}`, requiresNote: false }
}

export interface AppliedTransition {
  content: string
  message: string
}

/**
 * Provede přechod v textu souboru: změní stav (a u uvolnění Claimu smaže
 * `assignee` a `claimed-at`) a připíše záznam Ownera do Logu.
 */
export function applyTransition(
  content: string,
  transition: Transition,
  options: { note?: string; date: string },
): AppliedTransition {
  const note = (options.note ?? '').replace(/\s+/g, ' ').trim()
  if (transition.requiresNote && !note) {
    throw new Error(
      transition.kind === 'rework'
        ? 'U reworku napiš do poznámky, co je potřeba změnit.'
        : 'U zrušení napiš do poznámky důvod.',
    )
  }
  const { fields } = parseItem(content)
  const id = fields.id || 'položka'

  let next = setField(content, 'status', transition.to)
  let action: string = transition.to
  if (transition.kind === 'release') {
    next = setField(next, 'assignee', '')
    next = setField(next, 'claimed-at', '')
    action = 'todo (uvolnění Claimu)'
  }
  next = appendLog(next, `${options.date} me: ${action}${note ? `: ${note}` : ''}`)
  return { content: next, message: `${id}: ${action}` }
}

/** Dnešní datum v místním čase ve tvaru YYYY-MM-DD. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
