/**
 * Přesun karty mezi sloupci nástěnky. Použije stejné přechody a stejný zápis
 * jako změna stavu v detailu: čte aktuální soubor, ověří stav a zapíše jedním commitem.
 */
import type { ItemKind } from './detail'
import type { GitHubClient } from './github'
import { parseItem } from './item'
import { missingForTodo } from './sections'
import { allowedTransitions, applyTransition, today, type Transition } from './workflow'

export interface MoveSubject {
  kind: ItemKind
  status: string
  assignee: string
  pr?: string
}

/** Povolené cíle přesunu karty podle workflow (stejné jako tlačítka v detailu). */
export function moveTargets(subject: MoveSubject): Transition[] {
  return allowedTransitions(subject.kind, {
    status: subject.status,
    assignee: subject.assignee,
    pr: subject.pr ?? '',
  })
}

export class MoveRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MoveRefusedError'
  }
}

export interface MoveRequest {
  path: string
  kind: ItemKind
  /** Stav karty v okamžiku, kdy ji Owner přesouval. */
  from: string
  transition: Transition
  note?: string
}

/** Chybějící sekce před posunem z refinementu do `todo`. */
export function missingBeforeTodo(kind: ItemKind, status: string, to: string, content: string) {
  return status === 'refinement' && to === 'todo' ? missingForTodo(kind, content) : []
}

/**
 * Přesune položku: načte aktuální soubor, zkontroluje, že stav i přechod pořád platí,
 * a zapíše změnu se `sha` načtené verze (cizí změnu nikdy nepřepíše; při konfliktu
 * `writeFile` vyhodí konflikt).
 */
export async function moveItem(client: GitHubClient, request: MoveRequest): Promise<void> {
  const file = await client.readFile(request.path)
  const { fields } = parseItem(file.content)
  const now = fields.status ?? ''
  if (now !== request.from) {
    throw new MoveRefusedError(
      `Stav se mezitím změnil na ${now || '—'}, přesun už neplatí. Načti nástěnku znovu.`,
    )
  }
  const allowed = allowedTransitions(request.kind, fields).some(
    (t) => t.to === request.transition.to && t.kind === request.transition.kind,
  )
  if (!allowed) {
    throw new MoveRefusedError('Tento přesun už pro aktuální verzi neplatí. Načti nástěnku znovu.')
  }
  const applied = applyTransition(file.content, request.transition, {
    note: request.note,
    date: today(),
  })
  await client.writeFile(request.path, applied.content, file.sha, applied.message)
}
