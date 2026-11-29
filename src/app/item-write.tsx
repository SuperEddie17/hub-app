import { useState } from 'preact/hooks'
import type { LoadedItem } from '../lib/detail'
import { isConflict } from '../lib/github'
import { parseItem } from '../lib/item'
import { today, type AppliedTransition } from '../lib/workflow'
import { useHub } from './hub-context'

export type WriteProblem = { kind: 'conflict' } | { kind: 'error'; message: string } | null

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

export interface ItemWriteOptions {
  item: LoadedItem
  /** Po uložení předá novou verzi položky. */
  onSaved: (item: LoadedItem) => void
  /** Načte aktuální verzi položky z hubu (po konfliktu). */
  onReload: () => Promise<void>
}

/**
 * Společná logika zápisu položky: změna se připraví nad aktuálním textem souboru
 * a zapíše jedním commitem se `sha`, takže cizí změnu nikdy nepřepíše. Při konfliktu
 * nabídne `reload`; rozepsané hodnoty drží volající, takže zůstanou.
 */
export function useItemWrite({ item, onSaved, onReload }: ItemWriteOptions) {
  const { client } = useHub()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<WriteProblem>(null)

  /** Vrátí `true`, když se změna zapsala. */
  async function run(prepare: (content: string, date: string) => AppliedTransition) {
    setProblem(null)
    let applied: AppliedTransition
    try {
      applied = prepare(item.content, today())
    } catch (error) {
      setProblem({ kind: 'error', message: messageOf(error) })
      return false
    }
    setBusy(true)
    try {
      const result = await client.writeFile(item.path, applied.content, item.sha, applied.message)
      onSaved({
        ...item,
        content: applied.content,
        sha: result.sha,
        parsed: parseItem(applied.content),
      })
      return true
    } catch (error) {
      setProblem(
        isConflict(error) ? { kind: 'conflict' } : { kind: 'error', message: messageOf(error) },
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  async function reload() {
    setBusy(true)
    try {
      await onReload()
      setProblem(null)
    } catch (error) {
      setProblem({ kind: 'error', message: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  return { busy, problem, run, reload, clearProblem: () => setProblem(null) }
}

export function WriteProblemView({
  problem,
  busy,
  onReload,
  kept,
}: {
  problem: WriteProblem
  busy: boolean
  onReload: () => void
  /** Co po načtení zůstane, např. „poznámka zůstane“. */
  kept: string
}) {
  if (problem?.kind === 'conflict') {
    return (
      <div class="alert alert-error" role="alert">
        <p>
          Položku mezitím změnil někdo jiný, nic jsem nepřepsal. Načti aktuální verzi a zkus to
          znovu, {kept}.
        </p>
        <button type="button" class="button" onClick={onReload} disabled={busy}>
          Načíst znovu
        </button>
      </div>
    )
  }
  if (problem?.kind === 'error') {
    return (
      <p class="alert alert-error" role="alert">
        {problem.message}
      </p>
    )
  }
  return null
}
