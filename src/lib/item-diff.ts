/**
 * Co se mezi dvěma verzemi položky změnilo: pole hlavičky, sekce a nové záznamy
 * v Logu. Slouží k vysvětlení konfliktu („kdo a co mezitím změnil“).
 */
import { getSection, type ParsedItem } from './item'

export interface FieldChange {
  field: string
  from: string
  to: string
}

export interface ItemChanges {
  fields: FieldChange[]
  /** Názvy sekcí (bez Logu), jejichž text se změnil, přibyl nebo zmizel. */
  sections: string[]
  /** Záznamy Logu, které v původní verzi nebyly (bez `- `). */
  newLog: string[]
  /** Autoři nových záznamů v Logu (`me`, `agent:<jméno>`), bez opakování. */
  authors: string[]
}

const LOG_AUTHOR = /^\d{4}-\d{2}-\d{2}\s+(me|agent:[^\s:]+):/

export function logEntries(item: ParsedItem): string[] {
  return (getSection(item, 'Log') ?? '')
    .split(/\r?\n/)
    .filter((line) => /^\s*-\s+/.test(line))
    .map((line) => line.replace(/^\s*-\s+/, '').trim())
}

export function logAuthor(entry: string): string | null {
  return LOG_AUTHOR.exec(entry)?.[1] ?? null
}

/** Záznamy z `after`, které v `before` nejsou (Log se jen připisuje, ale nespoléhá na to). */
function newEntries(before: string[], after: string[]): string[] {
  const remaining = new Map<string, number>()
  for (const entry of before) remaining.set(entry, (remaining.get(entry) ?? 0) + 1)
  return after.filter((entry) => {
    const left = remaining.get(entry) ?? 0
    if (left === 0) return true
    remaining.set(entry, left - 1)
    return false
  })
}

export function diffItems(before: ParsedItem, after: ParsedItem): ItemChanges {
  const keys = [...new Set([...Object.keys(before.fields), ...Object.keys(after.fields)])]
  const fields = keys
    .map((field) => ({ field, from: before.fields[field] ?? '', to: after.fields[field] ?? '' }))
    .filter((c) => c.from !== c.to)
  if (before.heading !== after.heading && !fields.some((c) => c.field === 'title')) {
    fields.push({ field: 'title', from: before.heading, to: after.heading })
  }

  const titles = [
    ...new Set(
      [...before.sections, ...after.sections].map((s) => s.title).filter((t) => t !== 'Log'),
    ),
  ]
  const sections = titles.filter((t) => getSection(before, t) !== getSection(after, t))

  const newLog = newEntries(logEntries(before), logEntries(after))
  const authors = [...new Set(newLog.map(logAuthor).filter((a): a is string => a !== null))]
  return { fields, sections, newLog, authors }
}

export function hasChanges(changes: ItemChanges): boolean {
  return changes.fields.length + changes.sections.length + changes.newLog.length > 0
}
