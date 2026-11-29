/**
 * Čtení a zápis markdown souborů hubu (Epic, Story, Task, PROJECT.md).
 *
 * Hlavička je jednoduchý YAML (`klíč: hodnota  # komentář`). Záměrně se nezpracovává
 * YAML knihovnou: zápis musí změnit jen dotčený řádek a zachovat komentáře, zarovnání
 * i pořadí polí, aby commity v hubu zůstaly čitelné.
 */

export interface ItemSection {
  /** Název sekce bez `## `, např. `Log`. */
  title: string
  /** Text sekce bez nadpisu, s oříznutými prázdnými řádky na začátku a konci. */
  body: string
}

export interface ParsedItem {
  /** Hodnoty polí hlavičky bez komentářů; prázdné pole je `''`. */
  fields: Record<string, string>
  /** Nadpis `# ...` pod hlavičkou, nebo `''`. */
  heading: string
  sections: ItemSection[]
}

interface Lines {
  lines: string[]
  eol: string
  trailingNewline: boolean
}

interface FieldLine {
  key: string
  /** Hodnota tak, jak je v souboru (případně v uvozovkách). */
  rawValue: string
  /** Mezery a komentář za hodnotou, např. `          # refinement | todo`. */
  comment: string
}

const HEADER_DELIMITER = '---'
const FIELD_LINE = /^([A-Za-z][\w-]*):(.*)$/

export class ItemFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ItemFormatError'
  }
}

export function parseItem(text: string): ParsedItem {
  const { lines } = splitLines(text)
  const header = findHeader(lines)
  const fields: Record<string, string> = {}
  if (header) {
    for (let i = header.start + 1; i < header.end; i++) {
      const field = parseFieldLine(lines[i]!)
      if (field) fields[field.key] = unquote(field.rawValue)
    }
  }

  const bodyStart = header ? header.end + 1 : 0
  let heading = ''
  const sections: ItemSection[] = []
  let current: { title: string; lines: string[] } | null = null
  let inFence = false

  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i]!
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    if (!inFence && line.startsWith('## ')) {
      if (current) sections.push(toSection(current))
      current = { title: line.slice(3).trim(), lines: [] }
    } else if (!inFence && !current && !heading && line.startsWith('# ')) {
      heading = line.slice(2).trim()
    } else if (current) {
      current.lines.push(line)
    }
  }
  if (current) sections.push(toSection(current))

  return { fields, heading, sections }
}

export function getSection(item: ParsedItem, title: string): string | undefined {
  return item.sections.find((s) => s.title === title)?.body
}

/** Rozloží hodnotu seznamu `[a, b]` na pole. Prázdná hodnota i `[]` dají `[]`. */
export function parseList(value: string): string[] {
  const trimmed = value.trim()
  if (!trimmed) return []
  const inner = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
  return inner
    .split(',')
    .map((part) => unquote(part.trim()))
    .filter(Boolean)
}

/**
 * Nastaví hodnotu pole v hlavičce. Změní jen řádek daného pole, komentář zůstane
 * na stejném sloupci. Chybějící pole se přidá na konec hlavičky.
 */
export function setField(text: string, key: string, value: string): string {
  assertSingleLine(value, `Hodnota pole ${key}`)
  return replaceFieldValue(text, key, formatScalar(value))
}

/** Nastaví pole se seznamem, např. `labels: [ui, api]`. */
export function setList(text: string, key: string, items: string[]): string {
  for (const item of items) {
    assertSingleLine(item, `Položka seznamu ${key}`)
    if (/[,[\]]/.test(item)) throw new ItemFormatError(`Položka seznamu ${key} obsahuje , nebo [ ]`)
  }
  return replaceFieldValue(text, key, `[${items.map((i) => i.trim()).join(', ')}]`)
}

/**
 * Připíše záznam `- <entry>` na konec sekce `## Log`. Když sekce chybí,
 * založí ji na konci souboru.
 */
export function appendLog(text: string, entry: string): string {
  assertSingleLine(entry, 'Záznam do Logu')
  const trimmedEntry = entry.trim()
  if (!trimmedEntry) throw new ItemFormatError('Záznam do Logu je prázdný')
  const doc = splitLines(text)
  const { lines } = doc
  const newLine = `- ${trimmedEntry}`

  const header = findHeader(lines)
  let logStart = -1
  let inFence = false
  for (let i = header ? header.end + 1 : 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i]!)) inFence = !inFence
    if (!inFence && /^## Log\s*$/.test(lines[i]!)) logStart = i
  }

  if (logStart === -1) {
    while (lines.length && lines[lines.length - 1]!.trim() === '') lines.pop()
    lines.push('', '## Log', newLine)
    return joinLines({ ...doc, trailingNewline: true })
  }

  let sectionEnd = lines.length
  inFence = false
  for (let i = logStart + 1; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i]!)) inFence = !inFence
    if (!inFence && /^#{1,2} /.test(lines[i]!)) {
      sectionEnd = i
      break
    }
  }
  // Záznam patří za poslední neprázdný řádek sekce, prázdné řádky před další sekcí zůstanou.
  let insertAt = sectionEnd
  while (insertAt > logStart + 1 && lines[insertAt - 1]!.trim() === '') insertAt--
  lines.splice(insertAt, 0, newLine)
  const isLast = sectionEnd === lines.length - 1
  return joinLines({ ...doc, trailingNewline: doc.trailingNewline || isLast })
}

/**
 * Nastaví nadpis `# ...` pod hlavičkou. Mění jen ten řádek; když nadpis chybí,
 * vloží ho hned za hlavičku.
 */
export function setHeading(text: string, heading: string): string {
  assertSingleLine(heading, 'Nadpis')
  const value = heading.trim()
  if (!value) throw new ItemFormatError('Nadpis je prázdný')
  const doc = splitLines(text)
  const header = findHeader(doc.lines)
  const bodyStart = header ? header.end + 1 : 0
  let inFence = false
  for (let i = bodyStart; i < doc.lines.length; i++) {
    const line = doc.lines[i]!
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    if (inFence) continue
    if (line.startsWith('## ')) break
    if (line.startsWith('# ')) {
      doc.lines[i] = `# ${value}`
      return joinLines(doc)
    }
  }
  doc.lines.splice(bodyStart, 0, `# ${value}`)
  return joinLines({ ...doc, trailingNewline: doc.trailingNewline || doc.lines.length === 1 })
}

const FENCE = /^\s*(```|~~~)/
const isTopHeading = (line: string) => line.startsWith('# ') || line.startsWith('## ')

/**
 * Nastaví obsah sekce `## <title>`. Mění jen řádky mezi jejím nadpisem a dalším
 * nadpisem `#`/`##` (mimo bloky kódu); za obsahem nechá jeden prázdný řádek před
 * další sekcí. Chybějící sekci vloží před první existující sekci, která je v `order`
 * až za ní (pořadí podle šablony), jinak na konec souboru.
 *
 * Obsah nesmí mít nadpis `#`/`##` ani neuzavřený blok kódu, rozbil by strukturu souboru.
 */
export function setSection(
  text: string,
  title: string,
  body: string,
  order: readonly string[] = [],
): string {
  const bodyLines = sectionBodyLines(body, title)
  const doc = splitLines(text)
  const { lines } = doc
  const header = findHeader(lines)
  const bodyStart = header ? header.end + 1 : 0

  const headings: { index: number; section: string | null }[] = []
  let inFence = false
  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i]!
    if (FENCE.test(line)) inFence = !inFence
    if (inFence || !isTopHeading(line)) continue
    headings.push({ index: i, section: line.startsWith('## ') ? line.slice(3).trim() : null })
  }

  const at = headings.findIndex((h) => h.section === title)
  if (at !== -1) {
    const start = headings[at]!.index + 1
    const next = headings[at + 1]
    const end = next ? next.index : lines.length
    lines.splice(start, end - start, ...bodyLines, ...(next ? [''] : []))
    return joinLines({ ...doc, trailingNewline: doc.trailingNewline || !next })
  }

  const rank = order.indexOf(title)
  const before =
    rank === -1
      ? undefined
      : headings.find((h) => h.section !== null && order.indexOf(h.section) > rank)
  const block = [`## ${title}`, ...bodyLines]
  if (before) {
    lines.splice(before.index, 0, ...block, '')
    return joinLines(doc)
  }
  while (lines.length && lines[lines.length - 1]!.trim() === '') lines.pop()
  if (lines.length) lines.push('')
  lines.push(...block)
  return joinLines({ ...doc, trailingNewline: true })
}

function sectionBodyLines(body: string, title: string): string[] {
  if (/[\r\n]/.test(title) || !title.trim()) {
    throw new ItemFormatError('Název sekce musí být jeden neprázdný řádek')
  }
  const lines = body.split(/\r?\n/).map((line) => line.trimEnd())
  while (lines.length && lines[0] === '') lines.shift()
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  let inFence = false
  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence
    else if (!inFence && isTopHeading(line)) {
      throw new ItemFormatError(
        `Text sekce ${title} nesmí obsahovat nadpis „${line.slice(0, 40)}“ (použij ### a níž).`,
      )
    }
  }
  if (inFence) throw new ItemFormatError(`Text sekce ${title} má neuzavřený blok kódu.`)
  return lines
}

/**
 * Odstraní komentáře za hodnotami v hlavičce (`status: refinement   # refinement | todo`).
 * Šablony je mají jako nápovědu, položky v hubu ne.
 */
export function stripFieldComments(text: string): string {
  const doc = splitLines(text)
  const header = findHeader(doc.lines)
  if (!header) return text
  for (let i = header.start + 1; i < header.end; i++) {
    const field = parseFieldLine(doc.lines[i]!)
    if (!field?.comment) continue
    doc.lines[i] = `${field.key}:${field.rawValue ? ' ' + field.rawValue : ''}`
  }
  return joinLines(doc)
}

function replaceFieldValue(text: string, key: string, formatted: string): string {
  const doc = splitLines(text)
  const header = findHeader(doc.lines)
  if (!header) throw new ItemFormatError('Soubor nemá hlavičku ohraničenou ---')

  for (let i = header.start + 1; i < header.end; i++) {
    const field = parseFieldLine(doc.lines[i]!)
    if (field?.key !== key) continue
    doc.lines[i] = formatFieldLine(field, formatted)
    return joinLines(doc)
  }
  doc.lines.splice(header.end, 0, `${key}: ${formatted}`.trimEnd())
  return joinLines(doc)
}

function formatFieldLine(field: FieldLine, formatted: string): string {
  const prefix = `${field.key}:${formatted ? ' ' + formatted : ''}`
  if (!field.comment) return prefix
  // Komentář zůstane na původním sloupci, pokud se tam nová hodnota vejde.
  const originalPrefix = `${field.key}:${field.rawValue ? ' ' + field.rawValue : ''}`
  const column = originalPrefix.length + (field.comment.length - field.comment.trimStart().length)
  const pad = Math.max(1, column - prefix.length)
  return prefix + ' '.repeat(pad) + field.comment.trimStart()
}

function parseFieldLine(line: string): FieldLine | null {
  const match = FIELD_LINE.exec(line)
  if (!match) return null
  const key = match[1]!
  const rest = match[2]!
  const { value, comment } = splitComment(rest)
  return { key, rawValue: value.trim(), comment }
}

/** Oddělí komentář ` # ...` mimo uvozovky. */
function splitComment(rest: string): { value: string; comment: string } {
  let quote: string | null = null
  for (let i = 0; i < rest.length; i++) {
    const char = rest[i]!
    if (quote) {
      if (char === quote) quote = null
    } else if ((char === '"' || char === "'") && rest.slice(0, i).trim() === '') {
      quote = char
    } else if (char === '#' && (i === 0 || /\s/.test(rest[i - 1]!))) {
      const value = rest.slice(0, i)
      const trailing = value.length - value.trimEnd().length
      return { value, comment: rest.slice(i - trailing) }
    }
  }
  return { value: rest, comment: '' }
}

function unquote(value: string): string {
  const v = value.trim()
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    return v.slice(1, -1).replace(/\\(["\\])/g, '$1')
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'")
  }
  return v
}

function formatScalar(value: string): string {
  const v = value.trim()
  const needsQuotes = /: |\s#|:$/.test(v) || /^[[\]{}#&*!|>'"%@`]/.test(v)
  if (!needsQuotes) return v
  return `"${v.replace(/(["\\])/g, '\\$1')}"`
}

function assertSingleLine(value: string, what: string) {
  if (/[\r\n]/.test(value)) throw new ItemFormatError(`${what} nesmí obsahovat nový řádek`)
}

function findHeader(lines: string[]): { start: number; end: number } | null {
  if (lines[0]?.trim() !== HEADER_DELIMITER) return null
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]!.trim() === HEADER_DELIMITER) return { start: 0, end: i }
  }
  return null
}

function toSection(section: { title: string; lines: string[] }): ItemSection {
  const lines = [...section.lines]
  while (lines.length && lines[0]!.trim() === '') lines.shift()
  while (lines.length && lines[lines.length - 1]!.trim() === '') lines.pop()
  return { title: section.title, body: lines.join('\n') }
}

function splitLines(text: string): Lines {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const trailingNewline = text.endsWith('\n')
  const body = trailingNewline ? text.slice(0, text.endsWith('\r\n') ? -2 : -1) : text
  return { lines: body === '' ? [] : body.split(/\r?\n/), eol, trailingNewline }
}

function joinLines({ lines, eol, trailingNewline }: Lines): string {
  return lines.join(eol) + (trailingNewline && lines.length ? eol : '')
}
