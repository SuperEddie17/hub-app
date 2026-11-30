import { describe, expect, it } from 'vitest'
import { parseItem } from './item'
import { allowedTransitions, applyTransition, today } from './workflow'
import taskWithPlan from './__fixtures__/task-with-plan.md?raw'
import templateEpic from './__fixtures__/template-epic.md?raw'

const targets = (...args: Parameters<typeof allowedTransitions>) =>
  allowedTransitions(...args).map((t) => t.to)

describe('allowedTransitions – Bug', () => {
  it.each(['refinement', 'todo', 'in-progress', 'review', 'testing', 'done'])(
    'Bug má ve stavu %s stejné přechody jako Task',
    (status) => {
      for (const extra of [
        {},
        { assignee: 'me' },
        { pr: 'https://github.com/a/b/pull/1' },
      ] as Record<string, string>[]) {
        expect(allowedTransitions('bug', { status, ...extra })).toEqual(
          allowedTransitions('task', { status, ...extra }),
        )
      }
    },
  )

  it('označí uvolnění Claimu a rework', () => {
    expect(allowedTransitions('bug', { status: 'in-progress' }).map((t) => t.kind)).toContain(
      'release',
    )
    expect(allowedTransitions('bug', { status: 'testing' }).map((t) => t.kind)).toContain('rework')
  })
})

describe('allowedTransitions – Task', () => {
  it.each([
    ['refinement', {}, ['todo', 'cancelled']],
    ['todo', {}, ['in-progress', 'cancelled']],
    ['in-progress', { assignee: 'agent:claude-code' }, ['review', 'todo', 'cancelled']],
    ['in-progress', { assignee: 'me' }, ['review', 'todo', 'done', 'cancelled']],
    ['review', { pr: 'https://github.com/a/b/pull/1' }, ['testing', 'in-progress', 'cancelled']],
    ['review', { pr: '' }, ['testing', 'done', 'in-progress', 'cancelled']],
    ['testing', {}, ['done', 'in-progress', 'cancelled']],
    ['done', {}, []],
    ['cancelled', {}, []],
    ['neznamy', {}, []],
  ] as const)('%s %o → %o', (status, extra, expected) => {
    expect(targets('task', { status, ...extra })).toEqual(expected)
  })

  it('označí uvolnění Claimu, rework a zrušení', () => {
    const byTo = (status: string) =>
      Object.fromEntries(allowedTransitions('task', { status }).map((t) => [t.to, t]))
    expect(byTo('in-progress').todo).toMatchObject({ kind: 'release', requiresNote: false })
    expect(byTo('review')['in-progress']).toMatchObject({ kind: 'rework', requiresNote: true })
    expect(byTo('testing')['in-progress']).toMatchObject({ kind: 'rework', requiresNote: true })
    expect(byTo('todo').cancelled).toMatchObject({ kind: 'cancel', requiresNote: true })
    expect(byTo('todo')['in-progress']).toMatchObject({ kind: 'normal', label: '→ In Progress' })
  })
})

describe('allowedTransitions – Story a Epic', () => {
  it.each(['story', 'epic'] as const)('%s', (kind) => {
    expect(targets(kind, { status: 'refinement' })).toEqual(['todo', 'cancelled'])
    expect(targets(kind, { status: 'todo' })).toEqual(['in-progress', 'cancelled'])
    expect(targets(kind, { status: 'in-progress' })).toEqual(['done', 'cancelled'])
    expect(targets(kind, { status: 'review' })).toEqual([])
    expect(targets(kind, { status: 'done' })).toEqual([])
  })
})

describe('applyTransition', () => {
  const transition = (kind: 'task' | 'epic', status: string, to: string) =>
    allowedTransitions(kind, { ...parseItem('').fields, status, assignee: 'agent:x' }).find(
      (t) => t.to === to,
    )!

  it('na reálném tasku změní jen stav a připíše Log', () => {
    const { content, message } = applyTransition(
      taskWithPlan,
      transition('task', 'review', 'testing'),
      {
        date: '2026-11-30',
      },
    )
    expect(message).toBe('hub-gjqt4: testing')
    expect(content).toBe(
      taskWithPlan.replace('status: review\n', 'status: testing\n') + '- 2026-11-30 me: testing\n',
    )
  })

  it('poznámku připíše za stav a sloučí řádky', () => {
    const { content } = applyTransition(taskWithPlan, transition('task', 'review', 'in-progress'), {
      date: '2026-11-30',
      note: '  Prosím i dark mode.\nA testy. ',
    })
    expect(content.trimEnd().split('\n').pop()).toBe(
      '- 2026-11-30 me: in-progress: Prosím i dark mode. A testy.',
    )
  })

  it('uvolnění Claimu smaže assignee a claimed-at', () => {
    const before = taskWithPlan.replace('status: review', 'status: in-progress')
    const { content, message } = applyTransition(
      before,
      transition('task', 'in-progress', 'todo'),
      {
        date: '2026-11-30',
      },
    )
    const { fields } = parseItem(content)
    expect(fields).toMatchObject({ status: 'todo', assignee: '', 'claimed-at': '' })
    expect(message).toBe('hub-gjqt4: todo (uvolnění Claimu)')
    expect(content).toContain('- 2026-11-30 me: todo (uvolnění Claimu)\n')
  })

  it('rework a zrušení bez poznámky odmítne', () => {
    expect(() =>
      applyTransition(taskWithPlan, transition('task', 'review', 'in-progress'), { date: 'd' }),
    ).toThrow(/rework/i)
    expect(() =>
      applyTransition(taskWithPlan, transition('task', 'review', 'cancelled'), {
        date: 'd',
        note: ' ',
      }),
    ).toThrow(/důvod/)
  })

  it('funguje i na šabloně epicu se zarovnanými komentáři', () => {
    const { content } = applyTransition(templateEpic, transition('epic', 'refinement', 'todo'), {
      date: '2026-11-30',
    })
    expect(parseItem(content).fields.status).toBe('todo')
    expect(content).toContain('# refinement | todo | in-progress | done | cancelled')
  })
})

describe('today', () => {
  it('formátuje místní datum', () => {
    expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})
