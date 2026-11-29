import { useState } from 'preact/hooks'
import { addLogEntry, clearBlocked, setBlocked, waitsForPlanApproval } from '../lib/actions'
import { missingForTodo } from '../lib/sections'
import {
  allowedTransitions,
  applyTransition,
  type AppliedTransition,
  type Transition,
} from '../lib/workflow'
import { alwaysRetry, blockGuard, transitionGuard, unblockGuard } from '../lib/retry'
import {
  problemProps,
  useItemWrite,
  WriteProblemView,
  type ItemWriteOptions,
  type WriteAction,
} from './item-write'

export type ItemActionsProps = ItemWriteOptions

/** Akce nad položkou: změna stavu, zápis do Logu a blokace. Každá akce = jeden commit. */
export function ItemActions(props: ItemActionsProps) {
  const { item } = props
  const [note, setNote] = useState('')
  const [unready, setUnready] = useState<{ transition: Transition; missing: string[] } | null>(null)
  const writer = useItemWrite(props)
  const { busy, run: write } = writer
  const { fields } = item.parsed
  const blocked = fields.blocked ?? ''
  const transitions = allowedTransitions(item.kind, fields)

  /** Připraví změnu (může odmítnout chybějící poznámku) a zapíše ji jedním commitem. */
  function run(
    prepare: (content: string, note: string, date: string) => AppliedTransition,
    action: Omit<WriteAction, 'onDone'>,
  ) {
    setUnready(null)
    const text = note
    void write((content, date) => prepare(content, text, date), {
      ...action,
      onDone: () => setNote(''),
    })
  }

  /**
   * README: `todo` = má Popis a AC. Před posunem z refinementu upozorní na chybějící
   * sekce, Owner může přechod vědomě potvrdit.
   */
  function transition(t: Transition, confirmed = false) {
    if (!confirmed && fields.status === 'refinement' && t.to === 'todo') {
      const missing = missingForTodo(item.kind, item.content)
      if (missing.length) {
        setUnready({ transition: t, missing })
        return
      }
    }
    run((content, n, date) => applyTransition(content, t, { note: n, date }), {
      label: t.label,
      guard: transitionGuard(item.kind, t),
    })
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
              onClick={() => transition(t)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <div class="transitions" role="group" aria-label="Log a blokace">
        <button
          type="button"
          class="button"
          disabled={busy}
          onClick={() => run(addLogEntry, { label: 'Připsat do Logu', guard: alwaysRetry })}
        >
          Připsat do Logu
        </button>
        {blocked ? (
          <button
            type="button"
            class={`button${waitsForPlanApproval(blocked) ? ' button-primary' : ''}`}
            disabled={busy}
            onClick={() =>
              run(clearBlocked, {
                label: waitsForPlanApproval(blocked) ? 'Schválit plán' : 'Odblokovat',
                guard: unblockGuard,
              })
            }
          >
            {waitsForPlanApproval(blocked) ? 'Schválit plán' : 'Odblokovat'}
          </button>
        ) : (
          <button
            type="button"
            class="button"
            disabled={busy}
            onClick={() => run(setBlocked, { label: 'Zablokovat', guard: blockGuard })}
          >
            Zablokovat
          </button>
        )}
      </div>

      {unready && (
        <div class="alert alert-warning" role="alert">
          <p>
            Položka nemá vyplněné: {unready.missing.join(', ')}. Do ToDo patří jen připravené
            položky s Popisem a AC.
          </p>
          <div class="transitions">
            <button
              type="button"
              class="button"
              disabled={busy}
              onClick={() => transition(unready.transition, true)}
            >
              Přesto posunout do ToDo
            </button>
            <button type="button" class="button" onClick={() => setUnready(null)}>
              Zpět
            </button>
          </div>
        </div>
      )}
      <WriteProblemView {...problemProps(writer)} kept="poznámka zůstane" />
    </section>
  )
}
