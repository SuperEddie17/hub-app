import { describe, expect, it } from 'vitest'
import styles from '../ui/styles.css?raw'
import type { ItemKind } from './detail'
import {
  assignEpicColors,
  EPIC_PALETTE,
  epicColorOf,
  hashId,
  isEpicColor,
  type EpicColor,
} from './epic-color'
import { buildHierarchy, type HierarchyItem } from './hierarchy'

function item(kind: ItemKind, id: string, over: Partial<HierarchyItem> = {}): HierarchyItem {
  return {
    kind,
    id,
    title: id,
    status: 'todo',
    priority: 'medium',
    assignee: '',
    blocked: '',
    created: '2026-11-29',
    path: `${id}.md`,
    parent: '',
    ...over,
  }
}

/** Dvě různá ID se stejnou barvou podle hashe. */
function collidingIds(): [string, string] {
  const seen = new Map<number, string>()
  for (let i = 0; ; i++) {
    const id = `hub-${i.toString(36).padStart(5, '0')}`
    const slot = hashId(id) % EPIC_PALETTE.length
    const other = seen.get(slot)
    if (other) return [other, id]
    seen.set(slot, id)
  }
}

describe('assignEpicColors', () => {
  it('barva je stálá a nezávislá na pořadí načtení', () => {
    const items = [item('epic', 'hub-aaaaa'), item('epic', 'hub-bbbbb'), item('epic', 'hub-ccccc')]
    const a = assignEpicColors(buildHierarchy(items))
    const b = assignEpicColors(buildHierarchy([...items].reverse()))
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort())
    expect(a.get('hub-aaaaa')).toBe(EPIC_PALETTE[hashId('hub-aaaaa') % EPIC_PALETTE.length])
  })

  it('kolize posune novější Epic, starší barvu nezmění', () => {
    const [older, newer] = collidingIds()
    const alone = assignEpicColors(buildHierarchy([item('epic', older, { created: '2026-11-01' })]))
    const both = assignEpicColors(
      buildHierarchy([
        item('epic', newer, { created: '2026-11-29' }),
        item('epic', older, { created: '2026-11-01' }),
      ]),
    )
    expect(both.get(older)).toBe(alone.get(older))
    expect(both.get(newer)).not.toBe(both.get(older))
  })

  it('až 8 Epiců má každý jinou barvu', () => {
    const items = Array.from({ length: 8 }, (_, i) => item('epic', `hub-e000${i}`))
    expect(new Set(assignEpicColors(buildHierarchy(items)).values()).size).toBe(8)
  })

  it('pole color: barvu přepíše a zabere ji, neznámá hodnota se ignoruje', () => {
    const auto = assignEpicColors(buildHierarchy([item('epic', 'hub-aaaaa')])).get('hub-aaaaa')!
    const manual = EPIC_PALETTE.find((c) => c !== auto)!
    const colors = assignEpicColors(
      buildHierarchy([
        item('epic', 'hub-mmmmm', { color: auto }),
        item('epic', 'hub-aaaaa'),
        item('epic', 'hub-xxxxx', { color: 'zlatá' }),
      ]),
    )
    expect(colors.get('hub-mmmmm')).toBe(auto)
    expect(colors.get('hub-aaaaa')).not.toBe(auto)
    expect(isEpicColor(colors.get('hub-xxxxx'))).toBe(true)
    expect(manual).toBeTruthy()
  })
})

describe('epicColorOf', () => {
  const h = buildHierarchy([
    item('epic', 'e'),
    item('story', 's', { parent: 'e' }),
    item('story', 's-free'),
    item('task', 't-s', { parent: 's' }),
    item('task', 't-e', { parent: 'e' }),
    item('task', 't-free'),
    item('task', 't-free-story', { parent: 's-free' }),
  ])
  const colors = assignEpicColors(h)

  it('Task pod Story dostane barvu Epicu té Story', () => {
    expect(epicColorOf(h, colors, 't-s')).toEqual({
      epic: h.byId.get('e')!.item,
      color: colors.get('e'),
    })
    expect(epicColorOf(h, colors, 't-e')?.color).toBe(colors.get('e'))
    expect(epicColorOf(h, colors, 'e')?.epic.id).toBe('e')
  })

  it('Task bez Epicu je neutrální', () => {
    expect(epicColorOf(h, colors, 't-free')).toBeNull()
    expect(epicColorOf(h, colors, 't-free-story')).toBeNull()
  })
})

describe('paleta ve styles.css', () => {
  function vars(block: string): Record<string, string> {
    return Object.fromEntries(
      [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1]!, m[2]!]),
    )
  }
  const rootBlocks = [
    ...styles.matchAll(/(@media \(prefers-color-scheme: dark\) \{\s*)?:root \{([^}]*)\}/g),
  ]
  const light: Record<string, string> = {}
  const dark: Record<string, string> = {}
  for (const m of rootBlocks) Object.assign(m[1] ? dark : light, vars(m[2]!))

  function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi! + 0.05) / (lo! + 0.05)
  }

  it.each([
    ['světlý', light],
    ['tmavý', dark],
  ])('%s režim: štítek ≥ 4,5 : 1, proužek ≥ 3 : 1', (_, mode) => {
    for (const color of EPIC_PALETTE as readonly EpicColor[]) {
      const stripe = mode[`epic-${color}`]
      const bg = mode[`epic-${color}-bg`]
      expect(stripe, color).toBeTruthy()
      expect(bg, color).toBeTruthy()
      expect(contrast(mode.text!, bg!), `${color} text`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(stripe!, mode.surface!), `${color} proužek`).toBeGreaterThanOrEqual(3)
    }
  })

  it('každá barva má třídu .epic-<barva>', () => {
    for (const color of EPIC_PALETTE) expect(styles).toContain(`.epic-${color} {`)
  })
})
