import { describe, expect, it } from 'vitest'
import { addLogEntry, clearBlocked, setBlocked, waitsForPlanApproval } from './actions'
import { parseItem } from './item'
import taskWithPlan from './__fixtures__/task-with-plan.md?raw'
import templateTask from './__fixtures__/template-task.md?raw'

const DATE = '2026-11-30'
const blocked = (reason: string) => taskWithPlan.replace('blocked:\n', `blocked: ${reason}\n`)

describe('addLogEntry', () => {
  it('připíše jen nový řádek na konec Logu', () => {
    const { content, message } = addLogEntry(taskWithPlan, '  Prosím i dark mode.\n ', DATE)
    expect(content).toBe(taskWithPlan + `- ${DATE} me: Prosím i dark mode.\n`)
    expect(message).toBe('hub-gjqt4: zápis do Logu')
  })

  it('odmítne prázdný text', () => {
    expect(() => addLogEntry(taskWithPlan, '   ', DATE)).toThrow(/Logu/)
  })
})

describe('setBlocked', () => {
  it('nastaví důvod a zapíše ho do Logu', () => {
    const { content, message } = setBlocked(taskWithPlan, 'chybí token: CI', DATE)
    expect(parseItem(content).fields.blocked).toBe('chybí token: CI')
    expect(content).toBe(
      taskWithPlan.replace('blocked:\n', 'blocked: "chybí token: CI"\n') +
        `- ${DATE} me: blocked: chybí token: CI\n`,
    )
    expect(message).toBe('hub-gjqt4: blocked')
  })

  it('zachová komentář šablony', () => {
    const { content } = setBlocked(templateTask, 'čeká', DATE)
    expect(content).toMatch(/^blocked: čeká +# důvod, prázdné = neblokováno$/m)
  })

  it('odmítne prázdný důvod', () => {
    expect(() => setBlocked(taskWithPlan, '', DATE)).toThrow(/důvod/)
  })
})

describe('clearBlocked', () => {
  it('smaže blokaci a zapíše odblokování', () => {
    const before = blocked('čeká na Ownera')
    const { content, message } = clearBlocked(before, 'Vyřešeno.', DATE)
    expect(content).toBe(taskWithPlan + `- ${DATE} me: odblokováno: Vyřešeno.\n`)
    expect(message).toBe('hub-gjqt4: odblokováno')
  })

  it('u čekání na schválení plánu zapíše schválení', () => {
    const { content, message } = clearBlocked(
      blocked('čeká na schválení Implementation Planu'),
      '',
      DATE,
    )
    expect(content).toBe(taskWithPlan + `- ${DATE} me: Implementation Plan schválen\n`)
    expect(message).toBe('hub-gjqt4: plán schválen')
  })

  it('odmítne neblokovanou položku', () => {
    expect(() => clearBlocked(taskWithPlan, '', DATE)).toThrow(/není blokovaná/)
  })

  it('waitsForPlanApproval', () => {
    expect(waitsForPlanApproval('čeká na schválení Implementation Planu')).toBe(true)
    expect(waitsForPlanApproval('čeká na Ownera')).toBe(false)
  })
})
