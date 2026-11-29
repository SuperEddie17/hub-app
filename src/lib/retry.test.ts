import { describe, expect, it } from 'vitest'
import { parseItem, setField, setSection } from './item'
import {
  alwaysRetry,
  blockGuard,
  fieldGuard,
  sectionGuard,
  transitionGuard,
  unblockGuard,
} from './retry'
import { allowedTransitions } from './workflow'

const TASK = `---
id: hub-aaaaa
title: Přihlášení
status: in-progress
priority: medium
assignee: agent:claude-code
pr:
blocked:
---
# Přihlášení

## Popis
Text.

## Implementation Plan
1. Krok.

## Log
- 2026-11-29 me: todo
`
const p = parseItem
const field = (key: string, value: string, text = TASK) => setField(text, key, value)
const transition = (to: string, text = TASK) =>
  allowedTransitions('task', p(text).fields).find((t) => t.to === to)!

describe('transitionGuard', () => {
  it('povolí přechod, když se stav nezměnil', () => {
    const after = TASK + '- 2026-11-30 agent:claude-code: Poznámka.\n'
    expect(transitionGuard('task', transition('review'))(p(TASK), p(after))).toEqual({ ok: true })
  })

  it('odmítne, když se stav mezitím změnil', () => {
    const todo = field('status', 'todo')
    const verdict = transitionGuard('task', transition('in-progress', todo))(
      p(todo),
      p(field('status', 'in-progress', todo)),
    )
    expect(verdict).toEqual({
      ok: false,
      reason: 'Stav se mezitím změnil z ToDo na In Progress, přechod → In Progress už neplatí.',
    })
  })

  it('neuvolní Claim jiného agenta', () => {
    const verdict = transitionGuard('task', transition('todo'))(
      p(TASK),
      p(field('assignee', 'agent:jiny')),
    )
    expect(verdict.ok).toBe(false)
    expect(!verdict.ok && verdict.reason).toContain('agent:jiny')
  })

  it('odmítne přechod, který pro novou verzi neplatí', () => {
    const review = field('status', 'review')
    const verdict = transitionGuard('task', transition('done', review))(
      p(review),
      p(field('pr', 'https://github.com/x/y/pull/1', review)),
    )
    expect(verdict.ok).toBe(false)
  })
})

describe('blokace', () => {
  const blocked = field('blocked', 'čeká na schválení Implementation Planu')

  it('zablokovat jde jen neblokovanou položku', () => {
    expect(blockGuard(p(TASK), p(TASK))).toEqual({ ok: true })
    expect(blockGuard(p(TASK), p(blocked)).ok).toBe(false)
  })

  it('odblokovat jde jen se stejným důvodem', () => {
    expect(unblockGuard(p(blocked), p(blocked))).toEqual({ ok: true })
    expect(unblockGuard(p(blocked), p(TASK))).toEqual({
      ok: false,
      reason: 'Položka je mezitím odblokovaná.',
    })
    expect(unblockGuard(p(blocked), p(field('blocked', 'jiný důvod'))).ok).toBe(false)
  })

  it('schválit plán nejde, když se plán mezitím změnil', () => {
    const replanned = setSection(blocked, 'Implementation Plan', '1. Jiný krok.', [])
    expect(unblockGuard(p(blocked), p(replanned))).toEqual({
      ok: false,
      reason: 'Implementation Plan se mezitím změnil, nejdřív si přečti nový.',
    })
  })
})

describe('úpravy', () => {
  it('pole hlavičky: vadí jen změna stejného pole', () => {
    expect(fieldGuard('priority')(p(TASK), p(field('status', 'review')))).toEqual({ ok: true })
    expect(fieldGuard('priority')(p(TASK), p(field('priority', 'high')))).toEqual({
      ok: false,
      reason:
        'Prioritu mezitím změnil někdo jiný (medium → high). Zkontroluj novou hodnotu a případně ulož znovu.',
    })
    expect(fieldGuard('title')(p(TASK), p(TASK.replace('# Přihlášení', '# Jiný'))).ok).toBe(false)
  })

  it('sekce: vadí jen změna stejné sekce', () => {
    const plan = setSection(TASK, 'Implementation Plan', '2. Jiný.', [])
    expect(sectionGuard('Popis')(p(TASK), p(plan))).toEqual({ ok: true })
    expect(sectionGuard('Popis')(p(TASK), p(TASK.replace('Text.', 'Jiný.'))).ok).toBe(false)
  })

  it('zápis do Logu jde vždy', () => {
    expect(alwaysRetry(p(TASK), p(field('status', 'done')))).toEqual({ ok: true })
  })
})
