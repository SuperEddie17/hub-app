import { describe, expect, it } from 'vitest'
import { fakeHubClient, fakeSha, type WriteCall } from '../app/test-utils'
import { missingBeforeTodo, moveItem, moveTargets, MoveRefusedError } from './move'
import { allowedTransitions } from './workflow'

const PATH = 'projects/hub-app/tasks/hub-aaaaa.md'
const TASK = (status: string, extra = '') =>
  `---\nid: hub-aaaaa\ntitle: T\nstatus: ${status}\n${extra}---\n# T\n\n## Log\n- 2026-11-29 me: x\n`

function setup(content: string) {
  const files = { [PATH]: content }
  const writes: WriteCall[] = []
  return { files, writes, client: fakeHubClient(files, undefined, writes) }
}

const to = (kind: 'task' | 'story', fields: Record<string, string>, target: string) =>
  allowedTransitions(kind, fields).find((t) => t.to === target)!

describe('moveTargets', () => {
  it('odpovídá přechodům z detailu', () => {
    const subject = { kind: 'task' as const, status: 'todo', assignee: '' }
    expect(moveTargets(subject).map((t) => t.to)).toEqual(['in-progress', 'cancelled'])
  })

  it('Task s PR z review nejde rovnou do done', () => {
    const t = moveTargets({ kind: 'task', status: 'review', assignee: 'agent:x', pr: 'http://pr' })
    expect(t.map((x) => x.to)).not.toContain('done')
  })
})

describe('moveItem', () => {
  it('zapíše jeden commit se stavem a Logem', async () => {
    const { client, writes, files } = setup(TASK('todo'))
    await moveItem(client, {
      path: PATH,
      kind: 'task',
      from: 'todo',
      transition: to('task', { status: 'todo' }, 'in-progress'),
    })
    expect(writes).toHaveLength(1)
    expect(writes[0]!.message).toBe('hub-aaaaa: in-progress')
    expect(files[PATH]).toContain('status: in-progress')
    expect(files[PATH]).toContain('me: in-progress')
  })

  it('uvolnění Claimu smaže assignee a claimed-at', async () => {
    const content = TASK('in-progress', 'assignee: agent:x\nclaimed-at: 2026-11-29T10:00:00Z\n')
    const { client, files } = setup(content)
    const fields = { status: 'in-progress', assignee: 'agent:x' }
    await moveItem(client, {
      path: PATH,
      kind: 'task',
      from: 'in-progress',
      transition: to('task', fields, 'todo'),
    })
    expect(files[PATH]).toContain('status: todo')
    expect(files[PATH]).not.toMatch(/assignee: agent/)
    expect(files[PATH]).not.toMatch(/claimed-at: 2026/)
  })

  it('rework bez poznámky nic nezapíše', async () => {
    const { client, writes } = setup(TASK('review'))
    await expect(
      moveItem(client, {
        path: PATH,
        kind: 'task',
        from: 'review',
        transition: to('task', { status: 'review' }, 'in-progress'),
      }),
    ).rejects.toThrow(/poznámky/)
    expect(writes).toHaveLength(0)
  })

  it('když stav mezitím změnil někdo jiný, nic nezapíše', async () => {
    const { client, writes } = setup(TASK('in-progress', 'assignee: agent:x\n'))
    await expect(
      moveItem(client, {
        path: PATH,
        kind: 'task',
        from: 'todo',
        transition: to('task', { status: 'todo' }, 'in-progress'),
      }),
    ).rejects.toBeInstanceOf(MoveRefusedError)
    expect(writes).toHaveLength(0)
  })

  it('při konfliktu zápisu vyhodí chybu a soubor zůstane', async () => {
    const { client, files } = setup(TASK('todo'))
    const real = client.writeFile.bind(client)
    client.writeFile = async (p, c, _sha, m) => real(p, c, 'jine-sha', m)
    const before = files[PATH]
    await expect(
      moveItem(client, {
        path: PATH,
        kind: 'task',
        from: 'todo',
        transition: to('task', { status: 'todo' }, 'in-progress'),
      }),
    ).rejects.toThrow()
    expect(files[PATH]).toBe(before)
    expect(fakeSha(files[PATH]!)).toBeTruthy()
  })
})

describe('missingBeforeTodo', () => {
  it('upozorní jen při přesunu z refinementu do todo', () => {
    const blank = '---\nid: hub-aaaaa\nstatus: refinement\n---\n# T\n'
    expect(missingBeforeTodo('task', 'refinement', 'todo', blank).length).toBeGreaterThan(0)
    expect(missingBeforeTodo('task', 'todo', 'in-progress', blank)).toEqual([])
  })
})
