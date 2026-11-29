/**
 * Zaseklé Claimy (UC-26): Task `in-progress` s Agentem jako Assignee, na kterém
 * déle než 24 h nebyla aktivita. Aktivita = poslední commit, který změnil soubor tasku.
 */
import type { GitHubClient } from './github'

export const STALE_CLAIM_MS = 24 * 60 * 60 * 1000

const HOUR = 60 * 60 * 1000

export interface ClaimTask {
  id: string
  status: string
  assignee: string
  path: string
}

/** Claim Agenta; tasky Ownera (`me`) ani bez Assignee se nehlídají. */
export function isAgentClaim(task: Pick<ClaimTask, 'status' | 'assignee'>): boolean {
  return task.status === 'in-progress' && task.assignee.trim().startsWith('agent:')
}

/** Doba nečinnosti v ms, když přesáhla limit; jinak `null`. */
export function claimIdle(lastActivity: Date | null | undefined, now: Date): number | null {
  if (!lastActivity) return null
  const idle = now.getTime() - lastActivity.getTime()
  return idle > STALE_CLAIM_MS ? idle : null
}

/** „26 h“ do dvou dnů, pak „3 d 4 h“. */
export function formatIdle(ms: number): string {
  const hours = Math.floor(ms / HOUR)
  if (hours < 48) return `${hours} h`
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  return rest ? `${days} d ${rest} h` : `${days} d`
}

/**
 * Paralelně zjistí poslední aktivitu jen u Claimů Agentů. Task, u kterého se
 * aktivitu nepodaří zjistit, v mapě chybí (a neoznačí se).
 */
export async function loadClaimActivity(
  client: Pick<GitHubClient, 'lastCommitDate'>,
  tasks: readonly ClaimTask[],
): Promise<Map<string, Date>> {
  const claims = tasks.filter(isAgentClaim)
  const results = await Promise.all(
    claims.map(async (task) => {
      try {
        return [task.id, await client.lastCommitDate(task.path)] as const
      } catch {
        return [task.id, null] as const
      }
    }),
  )
  const activity = new Map<string, Date>()
  for (const [id, date] of results) if (date) activity.set(id, date)
  return activity
}
