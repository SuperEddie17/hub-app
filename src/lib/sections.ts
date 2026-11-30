/**
 * Úprava textových sekcí položky z detailu (UC-05) a kontrola připravenosti
 * před posunem do `todo` (README: `todo` = má Popis a AC).
 */
import type { ItemKind } from './detail'
import { appendLog, getSection, ItemFormatError, parseItem, setSection } from './item'
import type { AppliedTransition } from './workflow'

/** Pořadí sekcí podle šablon v `templates/` hubu. */
export const SECTION_ORDER: Record<ItemKind, readonly string[]> = {
  task: ['Popis', 'Acceptance Criteria', 'Implementation Plan', 'Result', 'Log'],
  bug: ['Popis', 'Acceptance Criteria', 'Implementation Plan', 'Result', 'Log'],
  story: ['Popis', 'Acceptance Criteria', 'Log'],
  epic: ['Popis', 'Roadmap', 'Log'],
}

/**
 * Sekce, které Owner upravuje v detailu. Log se jen připisuje, Implementation Plan
 * a Result patří Assigneeovi.
 */
export const EDITABLE_SECTIONS: Record<ItemKind, readonly string[]> = {
  task: ['Popis', 'Acceptance Criteria'],
  bug: ['Popis', 'Acceptance Criteria'],
  story: ['Popis', 'Acceptance Criteria'],
  epic: ['Popis', 'Roadmap'],
}

export function isEditableSection(kind: ItemKind, title: string): boolean {
  return EDITABLE_SECTIONS[kind].includes(title)
}

export function editSection(
  content: string,
  kind: ItemKind,
  title: string,
  body: string,
  date: string,
): AppliedTransition {
  if (!isEditableSection(kind, title)) {
    throw new Error(`Sekci ${title} v aplikaci upravit nejde.`)
  }
  const parsed = parseItem(content)
  const before = getSection(parsed, title)
  let next: string
  try {
    next = setSection(content, title, body, SECTION_ORDER[kind])
  } catch (error) {
    if (error instanceof ItemFormatError) throw new Error(error.message)
    throw error
  }
  if (before !== undefined && getSection(parseItem(next), title) === before) {
    throw new Error('Text se nezměnil, není co uložit.')
  }
  return {
    content: appendLog(next, `${date} me: úprava ${title}`),
    message: `${parsed.fields.id || 'položka'}: úprava ${title}`,
  }
}

/** Zástupné texty ze šablon hubu, které se nepočítají jako vyplněná sekce. */
const PLACEHOLDER_LINES = [
  /^-\s*\[[ xX]?\]\s*(\.\.\.|…)?$/,
  /^(\.\.\.|…)$/,
  /^_[^_]*_$/,
  /^Jako <kdo> chci <co>, abych <proč>\.$/,
  /^Co má epic obsahovat a v jakém pořadí\.$/,
]

/** Je sekce prázdná nebo jen se zástupným textem ze šablony? */
export function isBlankSection(body: string | undefined): boolean {
  if (body === undefined) return true
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .every((line) => PLACEHOLDER_LINES.some((re) => re.test(line)))
}

/** Sekce, které musí být vyplněné před `todo`. Pro Epic Popis a Roadmap. */
export function missingForTodo(kind: ItemKind, content: string): string[] {
  const parsed = parseItem(content)
  return EDITABLE_SECTIONS[kind].filter((title) => isBlankSection(getSection(parsed, title)))
}
