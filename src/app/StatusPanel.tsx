import { useState } from 'preact/hooks'
import type { LoadedItem } from '../lib/detail'
import { isConflict } from '../lib/github'
import { parseItem } from '../lib/item'
import { allowedTransitions, applyTransition, today, type Transition } from '../lib/workflow'
import { useHub } from './hub-context'

export interface StatusPanelProps {
  item: LoadedItem
  /** Po uložení předá novou verzi položky. */
  onSaved: (item: LoadedItem) => void
  /** Načte aktuální verzi položky z hubu (po konfliktu). */
  onReload: () => Promise<void>
}

type Problem = { kind: 'conflict' } | { kind: 'error'; message: string } | null

export function StatusPanel({ item, onSaved, onReload }: StatusPanelProps) {
  const { client } = useHub()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem>(null)
  const transitions = allowedTransitions(item.kind, item.parsed.fields)

  if (transitions.length === 0) return null

  async function run(transition: Transition) {
    setProblem(null)
    let applied
    try {
      applied = applyTransition(item.content, transition, { note, date: today() })
    } catch (error) {
      setProblem({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      return
    }
    setBusy(true)
    try {
      const result = await client.writeFile(item.path, applied.content, item.sha, applied.message)
      setNote('')
      onSaved({
        ...item,
        content: applied.content,
        sha: result.sha,
        parsed: parseItem(applied.content),
      })
    } catch (error) {
      setProblem(
        isConflict(error)
          ? { kind: 'conflict' }
          : { kind: 'error', message: error instanceof Error ? error.message : String(error) },
      )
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
      setProblem({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section class="status-panel" aria-label="Změnit stav">
      <h3>Změnit stav</h3>
      <label class="field">
        <span>Poznámka do Logu</span>
        <textarea
          name="note"
          rows={2}
          value={note}
          onInput={(e) => setNote(e.currentTarget.value)}
          placeholder="Nepovinné, u reworku a zrušení povinné"
          disabled={busy}
        />
      </label>
      <div class="transitions">
        {transitions.map((t) => (
          <button
            key={t.to}
            type="button"
            class={`button${t.kind === 'normal' ? ' button-primary' : ''}${t.kind === 'cancel' ? ' button-danger' : ''}`}
            disabled={busy}
            onClick={() => run(t)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {problem?.kind === 'conflict' && (
        <div class="alert alert-error" role="alert">
          <p>
            Položku mezitím změnil někdo jiný, nic jsem nepřepsal. Načti aktuální verzi a zkus to
            znovu, poznámka zůstane.
          </p>
          <button type="button" class="button" onClick={reload} disabled={busy}>
            Načíst znovu
          </button>
        </div>
      )}
      {problem?.kind === 'error' && (
        <p class="alert alert-error" role="alert">
          {problem.message}
        </p>
      )}
    </section>
  )
}
