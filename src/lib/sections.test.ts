import { describe, expect, it } from 'vitest'
import { getSection, parseItem, setSection } from './item'
import { editSection, isBlankSection, missingForTodo, SECTION_ORDER } from './sections'
import realTask from './__fixtures__/real-task.md?raw'
import realStory from './__fixtures__/real-story.md?raw'
import realEpic from './__fixtures__/real-epic.md?raw'
import templateTask from './__fixtures__/template-task.md?raw'
import templateStory from './__fixtures__/template-story.md?raw'
import templateEpic from './__fixtures__/template-epic.md?raw'

const DATE = '2026-11-30'

/** Text mezi `## <title>\n` a dalším nadpisem `## `. */
function rawSection(text: string, title: string): string {
  const start = text.indexOf(`## ${title}\n`) + `## ${title}\n`.length
  const end = text.indexOf('\n## ', start)
  return text.slice(start, end === -1 ? undefined : end + 1)
}

describe('setSection na reálných souborech hubu', () => {
  it('změní jen řádky Popisu ve Story, zbytek bajt po bajtu', () => {
    const old = rawSection(realStory, 'Popis')
    const next = setSection(
      realStory,
      'Popis',
      'Nový popis.\n\nDruhý odstavec.',
      SECTION_ORDER.story,
    )
    expect(next).toBe(realStory.replace(old, 'Nový popis.\n\nDruhý odstavec.\n\n'))
  })

  it('změní AC v Tasku, Implementation Plan i Log zůstanou', () => {
    const next = setSection(realTask, 'Acceptance Criteria', '- [ ] Jedno kritérium.')
    const before = parseItem(realTask)
    const after = parseItem(next)
    expect(getSection(after, 'Acceptance Criteria')).toBe('- [ ] Jedno kritérium.')
    expect(after.fields).toEqual(before.fields)
    for (const title of ['Popis', 'Implementation Plan', 'Log']) {
      expect(getSection(after, title)).toBe(getSection(before, title))
    }
    expect(next.slice(next.indexOf('## Implementation Plan'))).toBe(
      realTask.slice(realTask.indexOf('## Implementation Plan')),
    )
  })

  it('Roadmap v Epicu, prázdný text nechá jen nadpis a mezeru', () => {
    const next = setSection(realEpic, 'Roadmap', '  \n', SECTION_ORDER.epic)
    expect(next).toBe(realEpic.replace(rawSection(realEpic, 'Roadmap'), '\n'))
  })

  it('poslední sekce: obsah na konec souboru s koncovým řádkem', () => {
    const text = '---\nid: x\n---\n# X\n\n## Popis\nstarý'
    expect(setSection(text, 'Popis', 'nový')).toBe('---\nid: x\n---\n# X\n\n## Popis\nnový\n')
  })

  it('chybějící sekci vloží podle pořadí šablony', () => {
    const noAc = realStory.replace(/## Acceptance Criteria\n[\s\S]*?\n(?=## Log)/, '')
    const next = setSection(noAc, 'Acceptance Criteria', '- [ ] A', SECTION_ORDER.story)
    expect(next).toBe(noAc.replace('## Log\n', '## Acceptance Criteria\n- [ ] A\n\n## Log\n'))

    const noPopis = realTask.replace(/## Popis\n[\s\S]*?\n(?=## Acceptance)/, '')
    const withPopis = setSection(noPopis, 'Popis', 'P', SECTION_ORDER.task)
    expect(withPopis).toContain(
      '\n# Úprava hlavičky položky\n\n## Popis\nP\n\n## Acceptance Criteria\n',
    )

    const bare = '---\nid: x\n---\n# X\n'
    expect(setSection(bare, 'Popis', 'P', SECTION_ORDER.task)).toBe(
      '---\nid: x\n---\n# X\n\n## Popis\nP\n',
    )
  })

  it('zachová CRLF', () => {
    const crlf = realStory.replace(/\n/g, '\r\n')
    const next = setSection(crlf, 'Popis', 'A\nB')
    expect(next).toBe(setSection(realStory, 'Popis', 'A\nB').replace(/\n/g, '\r\n'))
  })

  it('nadpis uvnitř bloku kódu nepovažuje za sekci', () => {
    const text = '---\nid: x\n---\n## Popis\n```\n## Log\n```\n\n## Log\n- a\n'
    expect(setSection(text, 'Popis', 'nový')).toBe(
      '---\nid: x\n---\n## Popis\nnový\n\n## Log\n- a\n',
    )
    expect(setSection(text, 'Popis', '```md\n## v kódu\n```')).toContain(
      '## Popis\n```md\n## v kódu\n```\n\n## Log',
    )
  })

  it('odmítne nadpisy # a ## a neuzavřený blok kódu', () => {
    expect(() => setSection(realStory, 'Popis', 'a\n## Log\nb')).toThrow(/nadpis/)
    expect(() => setSection(realStory, 'Popis', '# Jiný')).toThrow(/nadpis/)
    expect(() => setSection(realStory, 'Popis', '```\nkód')).toThrow(/blok kódu/)
    expect(setSection(realStory, 'Popis', '### Podnadpis')).toContain('## Popis\n### Podnadpis\n\n')
  })
})

describe('editSection', () => {
  it('jeden commit s krátkým záznamem v Logu', () => {
    const { content, message } = editSection(realStory, 'story', 'Popis', 'Nový.', DATE)
    expect(message).toBe('hub-x39b6: úprava Popis')
    expect(content).toBe(setSection(realStory, 'Popis', 'Nový.') + `- ${DATE} me: úprava Popis\n`)
  })

  it('Log, Implementation Plan, Result a AC u Epicu upravit nejde', () => {
    for (const title of ['Log', 'Implementation Plan', 'Result']) {
      expect(() => editSection(realTask, 'task', title, 'x', DATE)).toThrow(/nejde/)
    }
    expect(() => editSection(realEpic, 'epic', 'Acceptance Criteria', 'x', DATE)).toThrow(/nejde/)
    expect(editSection(realEpic, 'epic', 'Roadmap', '1. A', DATE).message).toBe(
      'hub-2mp4y: úprava Roadmap',
    )
  })

  it('beze změny nic nezapíše', () => {
    const popis = getSection(parseItem(realStory), 'Popis')!
    expect(() => editSection(realStory, 'story', 'Popis', `\n${popis}\n\n`, DATE)).toThrow(
      /nezměnil/,
    )
  })
})

describe('missingForTodo', () => {
  it('šablony nejsou připravené', () => {
    expect(missingForTodo('task', templateTask)).toEqual(['Popis', 'Acceptance Criteria'])
    expect(missingForTodo('story', templateStory)).toEqual(['Popis', 'Acceptance Criteria'])
    expect(missingForTodo('epic', templateEpic)).toEqual(['Popis', 'Roadmap'])
  })

  it('reálné položky z hubu připravené jsou', () => {
    expect(missingForTodo('task', realTask)).toEqual([])
    expect(missingForTodo('story', realStory)).toEqual([])
    expect(missingForTodo('epic', realEpic)).toEqual([])
  })

  it('chybějící sekce i zástupný text', () => {
    expect(isBlankSection(undefined)).toBe(true)
    expect(isBlankSection('- [ ] ...\n- [ ]')).toBe(true)
    expect(isBlankSection('_Vyplní Assignee._')).toBe(true)
    expect(isBlankSection('- [ ] Skutečné kritérium')).toBe(false)
  })
})
