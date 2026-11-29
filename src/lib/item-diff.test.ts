import { describe, expect, it } from 'vitest'
import { diffItems, hasChanges, logAuthor } from './item-diff'
import { parseItem } from './item'

const BASE = `---
id: hub-aaaaa
title: Přihlášení
status: todo
assignee:
---
# Přihlášení

## Popis
Text.

## Log
- 2026-11-29 me: todo
`

describe('diffItems', () => {
  it('najde změněná pole, sekce, nové záznamy v Logu a jejich autory', () => {
    const after = BASE.replace('status: todo', 'status: in-progress')
      .replace('assignee:', 'assignee: agent:claude-code')
      .replace('Text.', 'Jiný text.')
      .concat('- 2026-11-30 agent:claude-code: Claim, začínám plán.\n')
    const changes = diffItems(parseItem(BASE), parseItem(after))
    expect(changes.fields).toEqual([
      { field: 'status', from: 'todo', to: 'in-progress' },
      { field: 'assignee', from: '', to: 'agent:claude-code' },
    ])
    expect(changes.sections).toEqual(['Popis'])
    expect(changes.newLog).toEqual(['2026-11-30 agent:claude-code: Claim, začínám plán.'])
    expect(changes.authors).toEqual(['agent:claude-code'])
    expect(hasChanges(changes)).toBe(true)
  })

  it('stejná verze nemá změny', () => {
    const changes = diffItems(parseItem(BASE), parseItem(BASE))
    expect(hasChanges(changes)).toBe(false)
    expect(changes.authors).toEqual([])
  })

  it('opakovaný stejný záznam v Logu se počítá jako nový', () => {
    const after = BASE + '- 2026-11-29 me: todo\n'
    expect(diffItems(parseItem(BASE), parseItem(after)).newLog).toEqual(['2026-11-29 me: todo'])
  })
})

describe('logAuthor', () => {
  it('pozná Ownera i agenta', () => {
    expect(logAuthor('2026-11-29 me: todo')).toBe('me')
    expect(logAuthor('2026-11-29 agent:claude-code: Claim')).toBe('agent:claude-code')
    expect(logAuthor('volný text')).toBeNull()
  })
})
