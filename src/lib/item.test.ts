import { describe, expect, it } from 'vitest'
import {
  ItemFormatError,
  appendLog,
  getSection,
  parseItem,
  parseList,
  setField,
  setHeading,
  setList,
  stripFieldComments,
} from './item'
import templateTask from './__fixtures__/template-task.md?raw'
import templateEpic from './__fixtures__/template-epic.md?raw'
import templateStory from './__fixtures__/template-story.md?raw'
import project from './__fixtures__/project.md?raw'
import taskWithPlan from './__fixtures__/task-with-plan.md?raw'
import story from './__fixtures__/story.md?raw'

const FIXTURES = { templateTask, templateEpic, templateStory, project, taskWithPlan, story }

/** Řádky, ve kterých se texty liší (předpokládá stejný počet řádků). */
function changedLines(before: string, after: string): string[] {
  const a = before.split('\n')
  const b = after.split('\n')
  expect(b.length).toBe(a.length)
  return b.filter((line, i) => line !== a[i])
}

describe('parseItem', () => {
  it('přečte všechna pole šablony tasku bez komentářů', () => {
    const { fields, heading, sections } = parseItem(templateTask)
    expect(fields).toEqual({
      id: '<klic>-<5znaku>',
      title: '<Název tasku>',
      status: 'refinement',
      priority: 'medium',
      parent: '',
      assignee: '',
      repo: '',
      pr: '',
      blocked: '',
      'plan-approval': 'false',
      'claimed-at': '',
      labels: '[]',
      created: 'YYYY-MM-DD',
    })
    expect(heading).toBe('<Název tasku>')
    expect(sections.map((s) => s.title)).toEqual([
      'Popis',
      'Acceptance Criteria',
      'Implementation Plan',
      'Result',
      'Log',
    ])
  })

  it('přečte šablony epicu a story', () => {
    expect(parseItem(templateEpic).fields.status).toBe('refinement')
    expect(parseItem(templateEpic).sections.map((s) => s.title)).toEqual([
      'Popis',
      'Roadmap',
      'Log',
    ])
    expect(parseItem(templateStory).fields.parent).toBe('')
  })

  it('přečte PROJECT.md', () => {
    const { fields, heading } = parseItem(project)
    expect(fields).toMatchObject({ key: 'hub', title: 'Hub App', status: 'active' })
    expect(heading).toBe('Hub App')
    expect(getSection(parseItem(project), 'Cíle')).toContain('bez serveru')
  })

  it('přečte reálný task se stavem, PR, plánem a Logem', () => {
    const item = parseItem(taskWithPlan)
    expect(item.fields).toMatchObject({
      id: 'hub-gjqt4',
      status: 'review',
      assignee: 'agent:claude-code',
      pr: 'https://github.com/SuperEddie17/hub-app/pull/1',
      'plan-approval': 'true',
      blocked: '',
    })
    expect(parseList(item.fields.labels!)).toEqual(['infra'])
    expect(getSection(item, 'Implementation Plan')).toContain('Vite + TypeScript + Preact')
    const log = getSection(item, 'Log')!.split('\n')
    expect(log.every((line) => line.startsWith('- '))).toBe(true)
    expect(log.length).toBeGreaterThan(3)
  })

  it('pozná nadpisy uvnitř bloku kódu', () => {
    const text = '---\nid: x\n---\n# X\n\n## Popis\n```\n## není sekce\n```\n\n## Log\n'
    expect(parseItem(text).sections.map((s) => s.title)).toEqual(['Popis', 'Log'])
  })

  it('soubor bez hlavičky', () => {
    expect(parseItem('# Jen nadpis\n').fields).toEqual({})
  })

  it('odstraní uvozovky a nepovažuje # v uvozovkách za komentář', () => {
    const text = "---\nblocked: \"čeká na: issue #5\"  # důvod\ntitle: 'it''s'\n---\n"
    expect(parseItem(text).fields).toEqual({ blocked: 'čeká na: issue #5', title: "it's" })
  })
})

describe('parseList', () => {
  it.each([
    ['', []],
    ['[]', []],
    ['[ui]', ['ui']],
    ['[ui, workflow]', ['ui', 'workflow']],
    ['[ "a", b ]', ['a', 'b']],
  ])('%s', (value, expected) => {
    expect(parseList(value)).toEqual(expected)
  })
})

describe('setField', () => {
  it('na reálném tasku změní jen jeden řádek', () => {
    for (const [key, value] of [
      ['status', 'testing'],
      ['assignee', 'me'],
      ['blocked', 'čeká na Ownera'],
      ['pr', ''],
    ]) {
      const after = setField(taskWithPlan, key!, value!)
      expect(changedLines(taskWithPlan, after)).toEqual([`${key}:${value ? ' ' + value : ''}`])
      expect(parseItem(after).fields[key!]).toBe(value)
    }
  })

  it('ve všech fixtures změní jen jeden řádek a zbytek zachová', () => {
    for (const [name, text] of Object.entries(FIXTURES)) {
      const after = setField(text, 'status', 'in-progress')
      expect(changedLines(text, after), name).toHaveLength(1)
      expect(parseItem(after).fields.status, name).toBe('in-progress')
    }
  })

  it('zachová komentář šablony na stejném sloupci', () => {
    const after = setField(templateTask, 'status', 'todo')
    const before = templateTask.split('\n').find((l) => l.startsWith('status:'))!
    const line = after.split('\n').find((l) => l.startsWith('status:'))!
    expect(line).toBe(
      'status: todo' +
        ' '.repeat(before.indexOf('#') - 'status: todo'.length) +
        before.slice(before.indexOf('#')),
    )
    expect(line.indexOf('#')).toBe(before.indexOf('#'))
  })

  it('vyplní prázdné pole s komentářem a nechá komentář na místě', () => {
    const after = setField(templateTask, 'parent', 'hub-c5t9e')
    const before = templateTask.split('\n').find((l) => l.startsWith('parent:'))!
    const line = after.split('\n').find((l) => l.startsWith('parent:'))!
    expect(line.startsWith('parent: hub-c5t9e ')).toBe(true)
    expect(line.indexOf('#')).toBe(before.indexOf('#'))
    expect(parseItem(after).fields.parent).toBe('hub-c5t9e')
  })

  it('dlouhá hodnota odsune komentář aspoň o mezeru', () => {
    const value = 'velmi dlouhý důvod blokace, který se do mezery nevejde'
    const line = setField(templateTask, 'priority', value)
      .split('\n')
      .find((l) => l.startsWith('priority:'))!
    expect(line).toBe(`priority: ${value} # high | medium | low`)
  })

  it('smazání hodnoty nenechá koncovou mezeru', () => {
    const after = setField(taskWithPlan, 'assignee', '')
    expect(after.split('\n')).toContain('assignee:')
  })

  it('chybějící pole přidá na konec hlavičky', () => {
    const after = setField(project, 'owner', 'me')
    const lines = after.split('\n')
    expect(lines[lines.indexOf('---', 1) - 1]).toBe('owner: me')
    expect(parseItem(after).fields.owner).toBe('me')
  })

  it('hodnotu s dvojtečkou nebo # dá do uvozovek a přečte ji zpět', () => {
    for (const value of ['čeká na: Ownera', 'viz #5', '[ne seznam', '"citace"', 'konec:']) {
      expect(parseItem(setField(taskWithPlan, 'blocked', value)).fields.blocked).toBe(value)
    }
  })

  it('zachová CRLF a chybějící koncový newline', () => {
    const crlf = '---\r\nid: x\r\nstatus: todo\r\n---\r\n# X\r\n'
    expect(setField(crlf, 'status', 'done')).toBe(crlf.replace('todo', 'done'))
    const noEol = '---\nstatus: todo\n---\n# X'
    expect(setField(noEol, 'status', 'done')).toBe('---\nstatus: done\n---\n# X')
  })

  it('odmítne víceřádkovou hodnotu a soubor bez hlavičky', () => {
    expect(() => setField(taskWithPlan, 'blocked', 'a\nb')).toThrow(ItemFormatError)
    expect(() => setField('# bez hlavičky\n', 'status', 'todo')).toThrow(ItemFormatError)
  })
})

describe('setList', () => {
  it('změní seznam labels', () => {
    const after = setList(story, 'labels', ['ui', 'workflow'])
    expect(changedLines(story, after)).toEqual(['labels: [ui, workflow]'])
    expect(parseList(parseItem(after).fields.labels!)).toEqual(['ui', 'workflow'])
    expect(changedLines(story, setList(story, 'labels', []))).toEqual(['labels: []'])
  })

  it('odmítne čárku v položce', () => {
    expect(() => setList(story, 'labels', ['a,b'])).toThrow(ItemFormatError)
  })
})

describe('appendLog', () => {
  const entry = '2026-11-29 me: Prosím i dark mode.'

  it('připíše záznam na konec Logu reálného tasku a nic jiného nezmění', () => {
    const after = appendLog(taskWithPlan, entry)
    expect(after).toBe(taskWithPlan + `- ${entry}\n`)
  })

  it('připíše do prázdného Logu šablony', () => {
    expect(appendLog(templateEpic, entry)).toBe(templateEpic + `- ${entry}\n`)
  })

  it('připíše za poslední záznam i když za Logem jsou prázdné řádky', () => {
    const text = '---\nid: x\n---\n## Log\n- a\n\n\n'
    expect(appendLog(text, 'b')).toBe('---\nid: x\n---\n## Log\n- a\n- b\n\n\n')
  })

  it('Log uprostřed souboru: záznam jde před další sekci', () => {
    const text = '---\nid: x\n---\n## Log\n- a\n\n## Result\nhotovo\n'
    expect(appendLog(text, 'b')).toBe('---\nid: x\n---\n## Log\n- a\n- b\n\n## Result\nhotovo\n')
  })

  it('chybějící Log založí na konci', () => {
    expect(appendLog(project, entry)).toBe(project.trimEnd() + `\n\n## Log\n- ${entry}\n`)
  })

  it('soubor bez koncového newline', () => {
    expect(appendLog('---\nid: x\n---\n## Log\n- a', 'b')).toBe(
      '---\nid: x\n---\n## Log\n- a\n- b\n',
    )
  })

  it('zachová CRLF', () => {
    expect(appendLog('---\r\nid: x\r\n---\r\n## Log\r\n', 'b')).toBe(
      '---\r\nid: x\r\n---\r\n## Log\r\n- b\r\n',
    )
  })

  it('odmítne prázdný a víceřádkový záznam', () => {
    expect(() => appendLog(taskWithPlan, '  ')).toThrow(ItemFormatError)
    expect(() => appendLog(taskWithPlan, 'a\nb')).toThrow(ItemFormatError)
  })
})

describe('setHeading', () => {
  it('změní jen řádek nadpisu', () => {
    const next = setHeading(story, 'Nový název')
    const before = story.split('\n')
    const after = next.split('\n')
    expect(after).toHaveLength(before.length)
    const changed = after.filter((line, i) => line !== before[i])
    expect(changed).toEqual(['# Nový název'])
    expect(parseItem(next).heading).toBe('Nový název')
  })

  it('nadpis v kódu ani v sekci nepovažuje za nadpis položky', () => {
    const text = '---\nid: x\n---\n## Popis\n# Ne tenhle\n'
    expect(setHeading(text, 'Ano')).toBe('---\nid: x\n---\n# Ano\n## Popis\n# Ne tenhle\n')
  })

  it('chybějící nadpis vloží za hlavičku', () => {
    expect(setHeading('---\nid: x\n---\n', 'Ano')).toBe('---\nid: x\n---\n# Ano\n')
  })

  it('odmítne prázdný a víceřádkový nadpis', () => {
    expect(() => setHeading(story, ' ')).toThrow(ItemFormatError)
    expect(() => setHeading(story, 'a\nb')).toThrow(ItemFormatError)
  })
})

describe('stripFieldComments', () => {
  it('odstraní komentáře za hodnotami v hlavičce šablony, nic jiného', () => {
    const next = stripFieldComments(templateTask)
    expect(next).toContain('\nstatus: refinement\n')
    expect(next).toContain('\nparent:\n')
    expect(next).toContain('\nplan-approval: false\n')
    expect(next.split('---')[1]).not.toContain('#')
    expect(next.slice(next.indexOf('# <'))).toBe(templateTask.slice(templateTask.indexOf('# <')))
  })

  it('# uvnitř uvozovek nechá', () => {
    const text = '---\ntitle: "A # B"   # komentář\n---\n'
    expect(stripFieldComments(text)).toBe('---\ntitle: "A # B"\n---\n')
  })
})
