/**
 * Úprava hlavičky položky z detailu (UC-04): title, priorita, labels a parent.
 * Každá úprava je jeden commit `<id>: úprava <pole>` a záznam do Logu
 * `<datum> me: <pole>: <stará> → <nová>`. Pole workflow se tu needitují.
 */
import type { Priority } from './board'
import { canHaveParent, type ParentRef } from './create'
import { KIND_LABEL, type ItemKind } from './detail'
import {
  appendLog,
  ItemFormatError,
  parseItem,
  parseList,
  setField,
  setHeading,
  setList,
} from './item'
import type { AppliedTransition } from './workflow'

export const PRIORITIES: readonly Priority[] = ['high', 'medium', 'low']

/** Pole hlavičky, která jde v detailu upravit. */
export type EditableField = 'title' | 'priority' | 'labels' | 'parent'

const EMPTY = '—'

function show(value: string): string {
  return value || EMPTY
}

function showList(items: readonly string[]): string {
  return `[${items.join(', ')}]`
}

function finish(
  content: string,
  next: string,
  field: EditableField,
  before: string,
  after: string,
  date: string,
): AppliedTransition {
  const id = parseItem(content).fields.id || 'položka'
  return {
    content: appendLog(next, `${date} me: ${field}: ${before} → ${after}`),
    message: `${id}: úprava ${field}`,
  }
}

function unchanged(): never {
  throw new Error('Hodnota se nezměnila, není co uložit.')
}

/** Normalizuje název: jeden řádek, jednoduché mezery. */
function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim()
}

/** Změní `title` v hlavičce i nadpis `#` pod ní. */
export function editTitle(content: string, title: string, date: string): AppliedTransition {
  const value = cleanTitle(title)
  if (!value) throw new Error('Název nesmí být prázdný.')
  const { fields, heading } = parseItem(content)
  const before = fields.title ?? ''
  if (value === before && value === heading) unchanged()
  const next = setHeading(setField(content, 'title', value), value)
  return finish(content, next, 'title', show(before), value, date)
}

export function isPriority(value: string): value is Priority {
  return (PRIORITIES as readonly string[]).includes(value)
}

export function editPriority(content: string, priority: string, date: string): AppliedTransition {
  if (!isPriority(priority)) {
    throw new Error(`Priorita může být jen ${PRIORITIES.join(', ')}.`)
  }
  const before = parseItem(content).fields.priority ?? ''
  if (priority === before) unchanged()
  return finish(
    content,
    setField(content, 'priority', priority),
    'priority',
    show(before),
    priority,
    date,
  )
}

/**
 * Rozloží vstup `ui, api` (případně `[ui, api]`) na seznam labels: ořízne,
 * vynechá prázdné a duplicity. Odmítne `[ ]` uvnitř a nový řádek.
 */
export function parseLabelsInput(input: string): string[] {
  if (/[\r\n]/.test(input)) throw new Error('Labels nesmí obsahovat nový řádek.')
  let text = input.trim()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  if (/[[\]]/.test(text)) throw new Error('Labels odděl čárkou, bez hranatých závorek.')
  const labels: string[] = []
  for (const part of text.split(',')) {
    const label = part.replace(/\s+/g, ' ').trim()
    if (label && !labels.includes(label)) labels.push(label)
  }
  return labels
}

export function editLabels(content: string, input: string, date: string): AppliedTransition {
  const labels = parseLabelsInput(input)
  const before = parseList(parseItem(content).fields.labels ?? '')
  if (showList(labels) === showList(before)) unchanged()
  let next: string
  try {
    next = setList(content, 'labels', labels)
  } catch (error) {
    if (error instanceof ItemFormatError) throw new Error(error.message)
    throw error
  }
  return finish(content, next, 'labels', showList(before), showList(labels), date)
}

/**
 * Nastaví nebo smaže (`null`) rodiče podle pravidel README: Task pod Story nebo Epic,
 * Story pod Epic, Epic bez rodiče. Soubor zůstává na svém místě.
 */
export function editParent(
  content: string,
  kind: ItemKind,
  parent: ParentRef | null,
  date: string,
): AppliedTransition {
  const { fields } = parseItem(content)
  const before = fields.parent ?? ''
  const after = parent?.id ?? ''
  if (parent) {
    if (parent.id === fields.id) throw new Error('Položka nemůže být svým vlastním rodičem.')
    if (!canHaveParent(kind, parent.kind)) {
      throw new Error(
        `${KIND_LABEL[kind]} nemůže patřit pod ${KIND_LABEL[parent.kind]} (pravidla README hubu).`,
      )
    }
  }
  if (after === before) unchanged()
  return finish(
    content,
    setField(content, 'parent', after),
    'parent',
    show(before),
    show(after),
    date,
  )
}
