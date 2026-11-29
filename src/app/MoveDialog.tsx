import { useState } from 'preact/hooks'
import { STATUS_TITLES } from '../lib/board'
import type { HierarchyItem } from '../lib/hierarchy'
import type { Transition } from '../lib/workflow'

export interface MoveDialogState {
  item: HierarchyItem
  transition: Transition
  /** Chybějící sekce při posunu z refinementu do ToDo. */
  missing: string[]
}

export interface MoveDialogProps {
  state: MoveDialogState
  onConfirm: (note: string) => void
  onCancel: () => void
}

/** Poznámka k přesunu (rework, zrušení) nebo potvrzení přesunu nepřipravené položky do ToDo. */
export function MoveDialog({ state, onConfirm, onCancel }: MoveDialogProps) {
  const { item, transition, missing } = state
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const target = STATUS_TITLES[transition.to] ?? transition.to

  function submit(event: Event) {
    event.preventDefault()
    if (transition.requiresNote && !note.trim()) {
      setError(
        transition.kind === 'rework'
          ? 'Napiš do poznámky, co je potřeba změnit.'
          : 'Napiš do poznámky důvod zrušení.',
      )
      return
    }
    onConfirm(note)
  }

  return (
    <form class="move-dialog alert alert-warning" aria-label="Přesun karty" onSubmit={submit}>
      <p>
        <strong>
          {item.id}: přesun do {target}
        </strong>
      </p>
      {missing.length > 0 && (
        <p>
          Položka nemá vyplněné: {missing.join(', ')}. Do ToDo patří jen připravené položky s
          Popisem a AC.
        </p>
      )}
      {transition.requiresNote && (
        <label class="field">
          <span>Poznámka do Logu</span>
          <textarea
            name="move-note"
            rows={2}
            value={note}
            onInput={(e) => setNote(e.currentTarget.value)}
            autoFocus
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div class="transitions">
        <button type="submit" class="button button-primary">
          {missing.length > 0 ? 'Přesto přesunout do ToDo' : `Přesunout do ${target}`}
        </button>
        <button type="button" class="button" onClick={onCancel}>
          Zpět
        </button>
      </div>
    </form>
  )
}
