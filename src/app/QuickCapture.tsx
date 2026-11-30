import { useRef, useState } from 'preact/hooks'
import { createItem, type CreatedItem, type ParentRef } from '../lib/create'
import type { ItemKind } from '../lib/detail'
import type { Project } from '../lib/projects'
import { today } from '../lib/workflow'
import { useHub } from './hub-context'

export interface QuickCaptureProps {
  project: Project
  /** Typ zakládané položky: Task (výchozí) nebo Bug na Bug boardu. */
  kind?: ItemKind
  /** Rodič nového Tasku (aktivní filtr nástěnky), jinak bez rodiče. */
  parent?: ParentRef | null
  /** Založený Task, aby se jeho karta hned objevila na nástěnce. */
  onCreated: (item: CreatedItem) => void
}

/**
 * Rychlé zachycení nápadu (UC-03): název + Enter založí Task v `refinement`
 * jedním commitem. Pole zůstane aktivní pro další nápad.
 */
export function QuickCapture({
  project,
  kind = 'task',
  parent = null,
  onCreated,
}: QuickCaptureProps) {
  const { client } = useHub()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Aktuální text i během ukládání (uživatel může psát dál).
  const latest = useRef('')

  async function submit(event: Event) {
    event.preventDefault()
    input.current?.focus()
    if (busy) return
    const submitted = title
    if (!submitted.trim()) {
      setError('Napiš název nápadu.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const created = await createItem(
        client,
        project,
        { kind, title: submitted, parent },
        { date: today() },
      )
      onCreated(created)
      // Smaže se jen uložený text; co uživatel mezitím připsal, zůstane.
      if (latest.current === submitted) setText('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  function setText(value: string) {
    latest.current = value
    setTitle(value)
  }

  return (
    <form class="quick-capture" onSubmit={submit}>
      <div class="quick-capture-row">
        <input
          ref={input}
          aria-label="Nový nápad"
          name="idea"
          value={title}
          onInput={(e) => setText(e.currentTarget.value)}
          placeholder="Nový nápad…"
          enterKeyHint="send"
          autocomplete="off"
          aria-busy={busy}
        />
        <button type="submit" class="button" disabled={busy} aria-label="Přidat nápad">
          {busy ? '…' : 'Přidat'}
        </button>
      </div>
      {error && (
        <p class="alert alert-error quick-capture-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
