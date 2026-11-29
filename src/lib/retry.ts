/**
 * Pravidla, kdy jde akci po konfliktu zopakovat nad novou verzí položky.
 * Opakování je vždy nová akce nad novým textem a jeho `sha`; guard jen rozhodne,
 * jestli má ještě smysl (záměr Ownera platí i pro novou verzi).
 */
import { waitsForPlanApproval } from './actions'
import type { ItemKind } from './detail'
import type { EditableField } from './edit'
import { getSection, type ParsedItem } from './item'
import { allowedTransitions, type Transition } from './workflow'
import { STATUS_TITLES } from './board'

export type RetryVerdict = { ok: true } | { ok: false; reason: string }

/** `before` = verze, nad kterou Owner akci spustil, `after` = aktuální verze. */
export type RetryGuard = (before: ParsedItem, after: ParsedItem) => RetryVerdict

const OK: RetryVerdict = { ok: true }
const no = (reason: string): RetryVerdict => ({ ok: false, reason })
const show = (value: string) => value || '—'
const statusTitle = (status: string) => STATUS_TITLES[status] ?? show(status)

/** Zápis do Logu jen připisuje, jde zopakovat vždy. */
export const alwaysRetry: RetryGuard = () => OK

export function transitionGuard(kind: ItemKind, transition: Transition): RetryGuard {
  return (before, after) => {
    const from = before.fields.status ?? ''
    const now = after.fields.status ?? ''
    if (from !== now) {
      return no(
        `Stav se mezitím změnil z ${statusTitle(from)} na ${statusTitle(now)}, přechod ${transition.label} už neplatí.`,
      )
    }
    if (transition.kind === 'release') {
      const was = before.fields.assignee ?? ''
      const is = after.fields.assignee ?? ''
      if (was !== is) {
        return no(`Claim mezitím převzal ${show(is)} (místo ${show(was)}), jeho Claim neuvolním.`)
      }
    }
    const allowed = allowedTransitions(kind, after.fields).some(
      (t) => t.to === transition.to && t.kind === transition.kind,
    )
    if (!allowed) return no(`Přechod ${transition.label} už pro novou verzi neplatí.`)
    return OK
  }
}

export const blockGuard: RetryGuard = (_before, after) => {
  const now = after.fields.blocked ?? ''
  return now ? no(`Položka je mezitím zablokovaná: ${now}.`) : OK
}

export const unblockGuard: RetryGuard = (before, after) => {
  const was = before.fields.blocked ?? ''
  const now = after.fields.blocked ?? ''
  if (!now) return no('Položka je mezitím odblokovaná.')
  if (now !== was) return no(`Důvod blokace se mezitím změnil na: ${now}.`)
  if (
    waitsForPlanApproval(was) &&
    getSection(before, 'Implementation Plan') !== getSection(after, 'Implementation Plan')
  ) {
    return no('Implementation Plan se mezitím změnil, nejdřív si přečti nový.')
  }
  return OK
}

const FIELD_LABEL: Record<EditableField, string> = {
  title: 'Název',
  priority: 'Prioritu',
  labels: 'Labels',
  parent: 'Rodiče',
}

/** Úprava pole hlavičky: to pole nikdo jiný nezměnil, změny ostatních polí nevadí. */
export function fieldGuard(field: EditableField): RetryGuard {
  return (before, after) => {
    const was = before.fields[field] ?? ''
    const now = after.fields[field] ?? ''
    const headingChanged = field === 'title' && before.heading !== after.heading
    if (was === now && !headingChanged) return OK
    return no(
      `${FIELD_LABEL[field]} mezitím změnil někdo jiný (${show(was)} → ${show(now)}). Zkontroluj novou hodnotu a případně ulož znovu.`,
    )
  }
}

/** Úprava sekce: tu sekci nikdo jiný nezměnil. */
export function sectionGuard(title: string): RetryGuard {
  return (before, after) =>
    getSection(before, title) === getSection(after, title)
      ? OK
      : no(`Sekci ${title} mezitím změnil někdo jiný. Zkontroluj nový text a případně ulož znovu.`)
}
