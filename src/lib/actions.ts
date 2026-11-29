/**
 * Úpravy položky mimo změnu stavu: zápis do Logu a blokace.
 * Každá akce vrací nový text souboru a commit message pro jeden commit.
 */
import { appendLog, parseItem, setField } from './item'
import type { AppliedTransition } from './workflow'

export const PLAN_APPROVAL_REASON = 'čeká na schválení Implementation Planu'

function clean(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

function idOf(content: string): string {
  return parseItem(content).fields.id || 'položka'
}

/** Je položka zablokovaná kvůli čekání na schválení plánu (UC-13)? */
export function waitsForPlanApproval(blocked: string): boolean {
  return /schválení\s+Implementation\s+Plan/i.test(blocked)
}

export function addLogEntry(content: string, text: string, date: string): AppliedTransition {
  const entry = clean(text)
  if (!entry) throw new Error('Napiš, co se má do Logu zapsat.')
  return {
    content: appendLog(content, `${date} me: ${entry}`),
    message: `${idOf(content)}: zápis do Logu`,
  }
}

export function setBlocked(content: string, reason: string, date: string): AppliedTransition {
  const why = clean(reason)
  if (!why) throw new Error('Napiš do poznámky důvod blokace.')
  const next = appendLog(setField(content, 'blocked', why), `${date} me: blocked: ${why}`)
  return { content: next, message: `${idOf(content)}: blocked` }
}

export function clearBlocked(content: string, note: string, date: string): AppliedTransition {
  const { fields } = parseItem(content)
  if (!fields.blocked) throw new Error('Položka není blokovaná.')
  const extra = clean(note)
  const approval = waitsForPlanApproval(fields.blocked)
  const action = approval ? 'Implementation Plan schválen' : 'odblokováno'
  const next = appendLog(
    setField(content, 'blocked', ''),
    `${date} me: ${action}${extra ? `: ${extra}` : ''}`,
  )
  return {
    content: next,
    message: `${idOf(content)}: ${approval ? 'plán schválen' : 'odblokováno'}`,
  }
}
