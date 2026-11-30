import { useState } from 'preact/hooks'
import type { Priority } from '../lib/board'
import { canHaveParent, createItem, type ParentOption } from '../lib/create'
import { KIND_LABEL, type ItemKind } from '../lib/detail'
import type { Project } from '../lib/projects'
import { today } from '../lib/workflow'
import { useHub } from './hub-context'
import { ParentPicker } from './ParentPicker'
import { navigate, routeHref } from './route'

const KINDS: ItemKind[] = ['task', 'bug', 'story', 'epic']
const PRIORITIES: Priority[] = ['high', 'medium', 'low']

/** Formulář „Nová položka“: založí Task, Story nebo Epic ze šablony hubu jedním commitem. */
export function NewItem({ project }: { project: Project }) {
  const { client } = useHub()
  const [kind, setKind] = useState<ItemKind>('task')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [parent, setParent] = useState<ParentOption | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boardHref = routeHref({ name: 'board', slug: project.slug })

  function changeKind(next: ItemKind) {
    setKind(next)
    if (parent && !canHaveParent(next, parent.kind)) setParent(null)
  }

  async function submit(event: Event) {
    event.preventDefault()
    setError(null)
    if (!title.trim()) {
      setError('Napiš název položky.')
      return
    }
    setBusy(true)
    try {
      const created = await createItem(
        client,
        project,
        { kind, title, priority, parent },
        { date: today() },
      )
      // Zpět z detailu vede na nástěnku, ne znovu do formuláře.
      navigate({ name: 'item', slug: project.slug, id: created.id }, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <section>
      <nav class="subbar" aria-label="Navigace">
        <a class="button" href={boardHref}>
          ← Nástěnka
        </a>
        <span class="muted subbar-context">{project.title}</span>
      </nav>
      <h2 class="section-title">Nová položka</h2>

      {!project.key ? (
        <p class="alert alert-error" role="alert">
          Projekt nemá v PROJECT.md vyplněný key, takže nejde vytvořit ID položky.
        </p>
      ) : (
        <form class="new-item" onSubmit={submit} noValidate>
          <fieldset class="kind-choice" disabled={busy}>
            <legend>Typ</legend>
            {KINDS.map((k) => (
              <label key={k}>
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  checked={kind === k}
                  onChange={() => changeKind(k)}
                />
                {KIND_LABEL[k]}
              </label>
            ))}
          </fieldset>

          <label class="field">
            <span>Název</span>
            <input
              name="title"
              value={title}
              onInput={(e) => setTitle(e.currentTarget.value)}
              disabled={busy}
              autoFocus
              autoComplete="off"
              enterKeyHint="done"
            />
          </label>

          <label class="field">
            <span>Priorita</span>
            <select
              name="priority"
              value={priority}
              onChange={(e) => setPriority(e.currentTarget.value as Priority)}
              disabled={busy}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>

          <ParentPicker
            slug={project.slug}
            childKind={kind}
            value={parent?.id ?? ''}
            onChange={setParent}
            disabled={busy}
          />

          <p class="field-hint">
            Vznikne v Refinementu podle šablony templates/{kind}.md hubu, jedním commitem.
          </p>

          {error && (
            <p class="alert alert-error" role="alert">
              {error}
            </p>
          )}

          <div class="form-actions">
            <button type="submit" class="button button-primary" disabled={busy}>
              {busy ? 'Zakládám…' : `Založit ${KIND_LABEL[kind]}`}
            </button>
            <a class="button" href={boardHref}>
              Zrušit
            </a>
          </div>
        </form>
      )}
    </section>
  )
}
