import { useEffect, useState } from 'preact/hooks'
import { KIND_LABEL, loadItem, type LoadedItem } from '../lib/detail'
import { parseList } from '../lib/item'
import { STATUS_TITLES } from '../lib/board'
import type { Project } from '../lib/projects'
import { renderMarkdown } from '../ui/markdown'
import { useHub } from './hub-context'
import { routeHref } from './route'
import { HeaderEditor } from './HeaderEditor'
import { ItemActions } from './ItemActions'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; item: LoadedItem }

export function ItemDetail({ project, id }: { project: Project; id: string }) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    loadItem(client, project.slug, id).then(
      (item) => !cancelled && setLoad({ status: 'loaded', item }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Položku se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, project.slug, id, attempt])

  const boardHref = routeHref({ name: 'board', slug: project.slug })

  const replace = (item: LoadedItem) => setLoad({ status: 'loaded', item })
  // Po konfliktu se načte nová verze bez přechodu do stavu načítání, aby panel
  // se změnou stavu (a rozepsaná poznámka) zůstal.
  const reload = async () => replace(await loadItem(client, project.slug, id))

  return (
    <article class="detail">
      <nav class="subbar" aria-label="Navigace">
        <a class="button" href={boardHref}>
          ← Nástěnka
        </a>
        <span class="muted subbar-context">{project.title}</span>
      </nav>

      {load.status === 'loading' && <p class="muted">Načítám {id}…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>{load.message}</p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {load.status === 'loaded' && (
        <ItemView item={load.item} slug={project.slug} onSaved={replace} onReload={reload} />
      )}
    </article>
  )
}

interface ItemViewProps {
  item: LoadedItem
  slug: string
  onSaved: (item: LoadedItem) => void
  onReload: () => Promise<void>
}

function ItemView({ item, slug, onSaved, onReload }: ItemViewProps) {
  const { fields, heading, sections } = item.parsed
  const title = fields.title || heading || item.id
  const status = fields.status ?? ''
  const blocked = fields.blocked ?? ''
  const labels = parseList(fields.labels ?? '')
  const [editing, setEditing] = useState(false)

  return (
    <>
      <header class="detail-head">
        <p class="detail-kicker">
          <span class="badge">{KIND_LABEL[item.kind]}</span>
          <code>{item.id}</code>
        </p>
        <h2 class="detail-title">{title}</h2>
      </header>

      {blocked && (
        <p class="alert alert-error detail-blocked">
          <strong>Blokováno:</strong> {blocked}
        </p>
      )}

      <dl class="fields">
        <Field label="Stav">{status && (STATUS_TITLES[status] ?? status)}</Field>
        <Field label="Priorita">
          {fields.priority && (
            <span class={`priority priority-${fields.priority}`}>{fields.priority}</span>
          )}
        </Field>
        <Field label="Assignee">{fields.assignee}</Field>
        <Field label="Parent">
          {fields.parent && (
            <a href={routeHref({ name: 'item', slug, id: fields.parent })}>{fields.parent}</a>
          )}
        </Field>
        <Field label="PR">
          {fields.pr &&
            (/^https:\/\//.test(fields.pr) ? (
              <a href={fields.pr} target="_blank" rel="noopener noreferrer">
                {fields.pr.replace(/^https:\/\/github\.com\//, '')}
              </a>
            ) : (
              fields.pr
            ))}
        </Field>
        <Field label="Repo">{fields.repo}</Field>
        <Field label="Labels">
          {labels.length > 0 &&
            labels.map((label) => (
              <span key={label} class="label">
                {label}
              </span>
            ))}
        </Field>
        <Field label="Plan approval">{fields['plan-approval'] === 'true' ? 'ano' : ''}</Field>
        <Field label="Claimed">{fields['claimed-at']}</Field>
        <Field label="Založeno">{fields.created}</Field>
      </dl>

      <button
        type="button"
        class="button detail-edit-toggle"
        aria-expanded={editing}
        onClick={() => setEditing((v) => !v)}
      >
        {editing ? 'Zavřít úpravu hlavičky' : 'Upravit hlavičku'}
      </button>
      {editing && <HeaderEditor item={item} slug={slug} onSaved={onSaved} onReload={onReload} />}

      <ItemActions item={item} onSaved={onSaved} onReload={onReload} />

      {sections.map((section) => (
        <section key={section.title} class="detail-section">
          <h3>{section.title}</h3>
          {section.body.trim() ? (
            <div
              class="markdown"
              // Obsah je vyčištěný přes DOMPurify v renderMarkdown().
              dangerouslySetInnerHTML={{ __html: renderMarkdown(section.body) }}
            />
          ) : (
            <p class="muted">Prázdné.</p>
          )}
        </section>
      ))}
    </>
  )
}

/** Řádek přehledu; prázdné hodnoty se nezobrazují. */
function Field({ label, children }: { label: string; children: preact.ComponentChildren }) {
  const empty =
    children === undefined ||
    children === null ||
    children === '' ||
    children === false ||
    (Array.isArray(children) && children.length === 0)
  if (empty) return null
  return (
    <div class="field-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
