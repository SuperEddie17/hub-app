import { describe, expect, it } from 'vitest'
import { editLabels, editParent, editPriority, editTitle, parseLabelsInput } from './edit'
import { parseItem } from './item'
import taskWithPlan from './__fixtures__/task-with-plan.md?raw'
import templateTask from './__fixtures__/template-task.md?raw'

const DATE = '2026-11-30'
const log = (entry: string) => `- ${DATE} me: ${entry}\n`

describe('editTitle', () => {
  it('změní jen title, nadpis # a připíše Log', () => {
    const { content, message } = editTitle(taskWithPlan, '  Kostra   a nasazení ', DATE)
    expect(content).toBe(
      taskWithPlan
        .replace(
          'title: Kostra aplikace a nasazení na GitHub Pages\n',
          'title: Kostra a nasazení\n',
        )
        .replace('# Kostra aplikace a nasazení na GitHub Pages\n', '# Kostra a nasazení\n') +
        log('title: Kostra aplikace a nasazení na GitHub Pages → Kostra a nasazení'),
    )
    expect(message).toBe('hub-gjqt4: úprava title')
  })

  it('název s dvojtečkou dá do uvozovek, nadpis ne', () => {
    const { content } = editTitle(taskWithPlan, 'Fáze 2: PWA', DATE)
    expect(content).toContain('title: "Fáze 2: PWA"\n')
    expect(content).toContain('\n# Fáze 2: PWA\n')
    expect(parseItem(content).fields.title).toBe('Fáze 2: PWA')
  })

  it('dorovná nadpis, i když title sedí', () => {
    const before = taskWithPlan.replace('# Kostra aplikace', '# Stará kostra aplikace')
    const { content } = editTitle(before, 'Kostra aplikace a nasazení na GitHub Pages', DATE)
    expect(content).toContain('\n# Kostra aplikace a nasazení na GitHub Pages\n')
  })

  it('odmítne prázdný a nezměněný název', () => {
    expect(() => editTitle(taskWithPlan, '   ', DATE)).toThrow(/prázdný/)
    expect(() =>
      editTitle(taskWithPlan, 'Kostra aplikace a nasazení na GitHub Pages', DATE),
    ).toThrow(/nezměnila/)
  })
})

describe('editPriority', () => {
  it('změní jen řádek priority a zachová komentář šablony', () => {
    const { content, message } = editPriority(templateTask, 'high', DATE)
    expect(content).toBe(
      appendToLog(
        templateTask.replace(
          'priority: medium            # high | medium | low\n',
          'priority: high              # high | medium | low\n',
        ),
        log('priority: medium → high'),
      ),
    )
    expect(message).toMatch(/: úprava priority$/)
  })

  it('připustí jen high, medium, low', () => {
    expect(() => editPriority(taskWithPlan, 'urgent', DATE)).toThrow(/high, medium, low/)
    expect(() => editPriority(taskWithPlan, 'high', DATE)).toThrow(/nezměnila/)
  })
})

describe('editLabels', () => {
  it('zapíše seznam [a, b] a starou i novou hodnotu do Logu', () => {
    const { content, message } = editLabels(taskWithPlan, ' infra,ui , ,ui ', DATE)
    expect(content).toBe(
      taskWithPlan.replace('labels: [infra]\n', 'labels: [infra, ui]\n') +
        log('labels: [infra] → [infra, ui]'),
    )
    expect(message).toBe('hub-gjqt4: úprava labels')
  })

  it('prázdný vstup labels vyprázdní', () => {
    const { content } = editLabels(taskWithPlan, '', DATE)
    expect(content).toContain('labels: []\n')
    expect(content).toContain(log('labels: [infra] → []'))
  })

  it('přijme i zápis v hranatých závorkách, jiné závorky odmítne', () => {
    expect(parseLabelsInput('[a, b]')).toEqual(['a', 'b'])
    expect(() => parseLabelsInput('a, [b]')).toThrow(/závor/)
    expect(() => parseLabelsInput('a\nb')).toThrow(/nový řádek/)
    expect(() => editLabels(taskWithPlan, 'infra', DATE)).toThrow(/nezměnila/)
  })
})

describe('editParent', () => {
  it('nastaví rodiče, jen řádek parent a Log', () => {
    const { content, message } = editParent(
      taskWithPlan,
      'task',
      { id: 'hub-ssss2', kind: 'story' },
      DATE,
    )
    expect(content).toBe(
      taskWithPlan.replace('parent: hub-w8m3d\n', 'parent: hub-ssss2\n') +
        log('parent: hub-w8m3d → hub-ssss2'),
    )
    expect(message).toBe('hub-gjqt4: úprava parent')
  })

  it('smaže rodiče', () => {
    const { content } = editParent(taskWithPlan, 'task', null, DATE)
    expect(content).toBe(
      taskWithPlan.replace('parent: hub-w8m3d\n', 'parent:\n') + log('parent: hub-w8m3d → —'),
    )
  })

  it('hlídá pravidla README', () => {
    expect(() => editParent(taskWithPlan, 'story', { id: 'hub-x', kind: 'story' }, DATE)).toThrow(
      /Story nemůže patřit pod Story/,
    )
    expect(() => editParent(taskWithPlan, 'epic', { id: 'hub-x', kind: 'epic' }, DATE)).toThrow(
      /Epic nemůže/,
    )
    expect(() =>
      editParent(taskWithPlan, 'task', { id: 'hub-gjqt4', kind: 'story' }, DATE),
    ).toThrow(/vlastním rodičem/)
    expect(() =>
      editParent(taskWithPlan, 'task', { id: 'hub-w8m3d', kind: 'story' }, DATE),
    ).toThrow(/nezměnila/)
  })
})

/** Šablona končí sekcí Log bez záznamů; záznam patří za její nadpis. */
function appendToLog(text: string, entry: string): string {
  return text.trimEnd() + '\n' + entry
}
