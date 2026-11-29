import { useState } from 'preact/hooks'
import { addLogEntry, clearBlocked, setBlocked, waitsForPlanApproval } from '../lib/actions'
import type { LoadedItem } from '../lib/detail'
import { isConflict } from '../lib/github'
import { parseItem } from '../lib/item'
import { allowedTransitions, applyTransition, today, type AppliedTransition } from '../lib/workflow'
import { useHub } from './hub-context'

export interface ItemActionsProps {
  item: LoadedItem
  /** Po uložení předá novou verzi položky. */
  onSaved: (item: LoadedItem) => void
  /** Načte aktuální verzi položky z hubu (po konfliktu). */
  onReload: () => Promise<void>
}

type Problem = { kind: 'conflict' } | { kind: 'error'; message: string } | null

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Akce nad položkou: změna stavu, zápis do Logu a blokace. Každá akce = jeden commit. */
export function ItemActions({ item, onSaved, onReload }: ItemActionsProps) {
  const { client } = useHub()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem>(null)
  const { fields } = item.parsed
  const blocked = fields.blocked ?? ''
  const transitions = allowedTransitions(item.kind, fields)

  /** Připraví změnu (může odmítnout chybějící poznámku) a zapíše ji jedním commitem. */
  async function run(prepare: (content: string, note: string, date: string) => AppliedTransition) {
    setProblem(null)
    let applied: AppliedTransition
    try {
      applied = prepare(item.content, note, today())
    } catch (error) {
      setProblem({ kind: 'error', message: messageOf(error) })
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
        isConflict(error) ? { kind: 'conflict' } : { kind: 'error', message: messageOf(error) },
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
      setProblem({ kind: 'error', message: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section class="status-panel" aria-label="Akce">
      <h3>Akce</h3>
      <label class="field">
        <span>Poznámka do Logu</span>
        <textarea
          name="note"
          rows={2}
          value={note}
          onInput={(e) => setNote(e.currentTarget.value)}
          placeholder="Text záznamu, důvod blokace nebo poznámka ke změně stavu"
          disabled={busy}
        />
      </label>

      {transitions.length > 0 && (
        <div class="transitions" role="group" aria-label="Změnit stav">
          {transitions.map((t) => (
            <button
              key={t.to}
              type="button"
              class={`button${t.kind === 'normal' ? ' button-primary' : ''}${t.kind === 'cancel' ? ' button-danger' : ''}`}
              disabled={busy}
              onClick={() =>
                run((content, n, date) => applyTransition(content, t, { note: n, date }))
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <div class="transitions" role="group" aria-label="Log a blokace">
        <button type="button" class="button" disabled={busy} onClick={() => run(addLogEntry)}>
          Připsat do Logu
        </button>
        {blocked ? (
          <button
            type="button"
            class={`button${waitsForPlanApproval(blocked) ? ' button-primary' : ''}`}
            disabled={busy}
            onClick={() => run(clearBlocked)}
          >
            {waitsForPlanApproval(blocked) ? 'Schválit plán' : 'Odblokovat'}
          </button>
        ) : (
          <button type="button" class="button" disabled={busy} onClick={() => run(setBlocked)}>
            Zablokovat
          </button>
        )}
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
