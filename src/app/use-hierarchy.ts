import { useEffect, useState } from 'preact/hooks'
import { loadHierarchy, type Hierarchy } from '../lib/hierarchy'
import { useHub } from './hub-context'

export type HierarchyLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; hierarchy: Hierarchy }

/**
 * Hierarchie projektu pro detail položky; `retry` ji načte znovu. Změna
 * `version` (sha položky po uložení) ji načte znovu taky, aby sedělo např. nový rodič.
 */
export function useHierarchy(
  slug: string,
  version = '',
): { load: HierarchyLoad; retry: () => void } {
  const { client } = useHub()
  const [load, setLoad] = useState<HierarchyLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    loadHierarchy(client, slug).then(
      (hierarchy) => !cancelled && setLoad({ status: 'loaded', hierarchy }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Hierarchii se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, slug, version, attempt])

  return { load, retry: () => setAttempt((n) => n + 1) }
}
