import { describe, expect, it, vi } from 'vitest'
import {
  claimIdle,
  formatIdle,
  isAgentClaim,
  loadClaimActivity,
  STALE_CLAIM_MS,
  type ClaimTask,
} from './stale-claim'

const HOUR = 60 * 60 * 1000
const NOW = new Date('2026-11-29T12:00:00Z')

const task = (id: string, status: string, assignee: string): ClaimTask => ({
  id,
  status,
  assignee,
  path: `projects/hub-app/tasks/${id}.md`,
})

describe('isAgentClaim', () => {
  it('jen in-progress s Agentem', () => {
    expect(isAgentClaim(task('a', 'in-progress', 'agent:claude-code'))).toBe(true)
    expect(isAgentClaim(task('a', 'in-progress', 'me'))).toBe(false)
    expect(isAgentClaim(task('a', 'in-progress', ''))).toBe(false)
    expect(isAgentClaim(task('a', 'review', 'agent:claude-code'))).toBe(false)
  })
})

describe('claimIdle', () => {
  it('vrátí dobu nečinnosti až nad 24 h', () => {
    expect(claimIdle(new Date(NOW.getTime() - 25 * HOUR), NOW)).toBe(25 * HOUR)
    expect(claimIdle(new Date(NOW.getTime() - STALE_CLAIM_MS), NOW)).toBeNull()
    expect(claimIdle(new Date(NOW.getTime() - HOUR), NOW)).toBeNull()
    expect(claimIdle(null, NOW)).toBeNull()
  })
})

describe('formatIdle', () => {
  it('hodiny do dvou dnů, pak dny a hodiny', () => {
    expect(formatIdle(26 * HOUR + 59 * 60 * 1000)).toBe('26 h')
    expect(formatIdle(52 * HOUR)).toBe('2 d 4 h')
    expect(formatIdle(72 * HOUR)).toBe('3 d')
  })
})

describe('loadClaimActivity', () => {
  it('ptá se jen na Claimy Agentů a chybu přeskočí', async () => {
    const old = new Date(NOW.getTime() - 30 * HOUR)
    const lastCommitDate = vi.fn(async (path: string) => {
      if (path.includes('broken')) throw new Error('boom')
      return old
    })
    const activity = await loadClaimActivity({ lastCommitDate }, [
      task('agent', 'in-progress', 'agent:claude-code'),
      task('broken', 'in-progress', 'agent:x'),
      task('owner', 'in-progress', 'me'),
      task('todo', 'todo', ''),
    ])
    expect(lastCommitDate).toHaveBeenCalledTimes(2)
    expect([...activity]).toEqual([['agent', old]])
  })
})
