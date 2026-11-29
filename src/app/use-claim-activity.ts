import { useEffect, useMemo, useState } from 'preact/hooks'
import { isAgentClaim, loadClaimActivity, type ClaimTask } from '../lib/stale-claim'
import { useHub } from './hub-context'

/**
 * Poslední aktivita Claimů Agentů mezi `tasks`. Načítá se samostatně a paralelně,
 * takže nezdrží vykreslení; do té doby je mapa prázdná. Znovu se načte při změně
 * Claimů nebo `refresh` (např. Obnovit, nové `sha`).
 */
export function useClaimActivity(tasks: readonly ClaimTask[], refresh: unknown): Map<string, Date> {
  const { client } = useHub()
  const [activity, setActivity] = useState(() => new Map<string, Date>())
  const claims = useMemo(() => tasks.filter(isAgentClaim), [tasks])
  const key = claims.map((t) => `${t.id}|${t.path}`).join('\n')

  useEffect(() => {
    if (!claims.length) {
      setActivity(new Map())
      return
    }
    let cancelled = false
    loadClaimActivity(client, claims).then(
      (result) => !cancelled && setActivity(result),
      () => {},
    )
    return () => {
      cancelled = true
    }
    // `claims` se mění s každým načtením, rozhoduje jejich klíč.
  }, [client, key, refresh])

  return activity
}
