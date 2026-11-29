/**
 * Stálé barvy Epiců. Barva se odvodí z ID Epicu (hash do palety), takže je
 * stejná po obnovení i na jiném zařízení. Kolize v projektu se řeší posunem
 * na další volnou barvu v pořadí podle `created`, takže starší Epic barvu
 * nemění, když přibude nový. Pole `color:` v hlavičce Epicu barvu ručně přepíše.
 * Hodnoty barev jsou v `styles.css` (`--epic-<název>`), pro světlý i tmavý režim.
 */
import { epicOf, type Hierarchy, type HierarchyItem } from './hierarchy'

export const EPIC_PALETTE = [
  'blue',
  'green',
  'orange',
  'purple',
  'pink',
  'teal',
  'brown',
  'olive',
] as const

export type EpicColor = (typeof EPIC_PALETTE)[number]

export function isEpicColor(value: string | undefined): value is EpicColor {
  return (EPIC_PALETTE as readonly string[]).includes(value ?? '')
}

/** FNV-1a (32 bit); stejný výsledek v každém prohlížeči. */
export function hashId(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

function byCreated(a: HierarchyItem, b: HierarchyItem): number {
  return a.created.localeCompare(b.created) || a.id.localeCompare(b.id)
}

/** Barva každého Epicu projektu podle jeho ID. */
export function assignEpicColors(hierarchy: Hierarchy): Map<string, EpicColor> {
  const epics = [...hierarchy.byId.values()]
    .map((node) => node.item)
    .filter((item) => item.kind === 'epic')
    .sort(byCreated)
  const colors = new Map<string, EpicColor>()
  const used = new Set<EpicColor>()

  // Ruční volba má přednost a zabere svou barvu.
  for (const epic of epics) {
    if (isEpicColor(epic.color)) {
      colors.set(epic.id, epic.color)
      used.add(epic.color)
    }
  }
  for (const epic of epics) {
    if (colors.has(epic.id)) continue
    const start = hashId(epic.id) % EPIC_PALETTE.length
    let color: EpicColor = EPIC_PALETTE[start]!
    // Když jsou všechny barvy zabrané, zůstane barva podle hashe.
    for (let step = 0; step < EPIC_PALETTE.length; step++) {
      const candidate = EPIC_PALETTE[(start + step) % EPIC_PALETTE.length]!
      if (!used.has(candidate)) {
        color = candidate
        break
      }
    }
    colors.set(epic.id, color)
    used.add(color)
  }
  return colors
}

export interface EpicColorInfo {
  epic: HierarchyItem
  color: EpicColor
}

/** Epic položky (přímo, nebo přes její Story) a jeho barva. Bez Epicu `null`. */
export function epicColorOf(
  hierarchy: Hierarchy,
  colors: Map<string, EpicColor>,
  id: string,
): EpicColorInfo | null {
  const epic = epicOf(hierarchy, id)
  const color = epic && colors.get(epic.id)
  return epic && color ? { epic, color } : null
}
