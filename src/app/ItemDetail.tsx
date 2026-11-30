import { useEffect, useMemo, useState } from 'preact/hooks'
import { isWorkItem, loadItem, type LoadedItem } from '../lib/detail'
import { KindBadge } from '../ui/KindBadge'
import { parseList, type ItemSection } from '../lib/item'
import { EDITABLE_SECTIONS, isEditableSection, SECTION_ORDER } from '../lib/sections'
import { STATUS_TITLES } from '../lib/board'
import type { Project } from '../lib/projects'
import { renderMarkdown } from '../ui/markdown'
import { useHub } from './hub-context'
import { routeHref } from './route'
import { HeaderEditor } from './HeaderEditor'
import { SectionEditor } from './SectionEditor'
import { ItemActions } from './ItemActions'
import { ItemChildren } from './ItemChildren'
import { ItemTree } from './ItemTree'
import { EpicChip } from './EpicChip'
import { useHierarchy, type HierarchyLoad } from './use-hierarchy'
import { assignEpicColors, epicColorOf } from '../lib/epic-color'
import { claimIdle, formatIdle } from '../lib/stale-claim'
import { useClaimActivity } from './use-claim-activity'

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
  const reload = async () => {
    const next = await loadItem(client, project.slug, id)
    replace(next)
    return next
  }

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

/** Varování u Claimu Agenta bez aktivity déle než 24 h (UC-26). */
function StaleClaim({ item }: { item: LoadedItem }) {
  const { fields } = item.parsed
  const task = useMemo(
    () => [
      {
        id: item.id,
        status: fields.status ?? '',
        assignee: fields.assignee ?? '',
        path: item.path,
      },
    ],
    [item.id, item.path, fields.status, fields.assignee],
  )
  // Po každém uložení (nové `sha`) se aktivita zjistí znovu.
  const last = useClaimActivity(task, item.sha).get(item.id)
  const idle = claimIdle(last, new Date())
  if (idle === null || !last) return null
  return (
    <p class="alert alert-warning detail-stale" role="status">
      <strong>Zaseklý Claim:</strong> {fields.assignee} bez aktivity {formatIdle(idle)} (poslední
      změna {last.toLocaleString('cs-CZ')}). Claim uvolníš v Akcích tlačítkem Uvolnit Claim → ToDo.
    </p>
  )
}

/** Štítek Epicu položky v jeho barvě; bez Epicu nebo při chybě načtení nic. */
function DetailEpic({ load, id }: { load: HierarchyLoad; id: string }) {
  const epic = useMemo(() => {
    if (load.status !== 'loaded') return null
    return epicColorOf(load.hierarchy, assignEpicColors(load.hierarchy), id)
  }, [load, id])
  return epic ? <EpicChip title={epic.epic.title} color={epic.color} /> : null
}

/** Sekce, které detail ukáže nahoře a zvýrazněné. */
const PINNED_SECTIONS: Record<LoadedItem['kind'], readonly string[]> = {
  task: [],
  bug: [],
  story: [],
  epic: ['Roadmap'],
}

interface ItemViewProps {
  item: LoadedItem
  slug: string
  onSaved: (item: LoadedItem) => void
  onReload: () => Promise<LoadedItem>
}

function ItemView({ item, slug, onSaved, onReload }: ItemViewProps) {
  const { fields, heading, sections } = item.parsed
  const title = fields.title || heading || item.id
  const status = fields.status ?? ''
  const blocked = fields.blocked ?? ''
  const labels = parseList(fields.labels ?? '')
  const [editing, setEditing] = useState(false)
  const hierarchy = useHierarchy(slug, item.sha)
  const [editingSection, setEditingSection] = useState<string | null>(null)
  const all = withEditableSections(item.kind, sections)
  // Roadmap Epicu je hned nahoře a zvýrazněná, ostatní sekce v pořadí souboru.
  const isPinned = (title: string) => PINNED_SECTIONS[item.kind].includes(title)
  const pinned = all.filter((s) => isPinned(s.title))
  const rest = all.filter((s) => !isPinned(s.title))
  const renderSection = (section: ItemSection) => (
    <DetailSection
      key={section.title}
      section={section}
      highlight={isPinned(section.title)}
      editable={isEditableSection(item.kind, section.title)}
      editing={editingSection === section.title}
      onEdit={() => setEditingSection(section.title)}
      onClose={() => setEditingSection(null)}
      item={item}
      onSaved={onSaved}
      onReload={onReload}
    />
  )

  return (
    <>
      <header class="detail-head">
        <p class="detail-kicker">
          <KindBadge kind={item.kind} />
          <code>{item.id}</code>
          <DetailEpic load={hierarchy.load} id={item.id} />
        </p>
        <h2 class="detail-title">{title}</h2>
      </header>

      {isWorkItem(item.kind) && <StaleClaim item={item} />}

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

      {pinned.map(renderSection)}

      {!isWorkItem(item.kind) && (
        <>
          <ItemChildren slug={slug} id={item.id} load={hierarchy.load} onRetry={hierarchy.retry} />
          <ItemTree slug={slug} id={item.id} load={hierarchy.load} onRetry={hierarchy.retry} />
        </>
      )}

      {rest.map(renderSection)}
    </>
  )
}

/**
 * Sekce souboru doplněné o chybějící editovatelné sekce (prázdné), každou na místě
 * podle pořadí šablony, aby šly vyplnit.
 */
function withEditableSections(kind: LoadedItem['kind'], sections: ItemSection[]): ItemSection[] {
  const order = SECTION_ORDER[kind]
  const result = [...sections]
  for (const title of EDITABLE_SECTIONS[kind]) {
    if (result.some((s) => s.title === title)) continue
    const rank = order.indexOf(title)
    const at = result.findIndex((s) => order.indexOf(s.title) > rank)
    result.splice(at === -1 ? result.length : at, 0, { title, body: '' })
  }
  return result
}

interface DetailSectionProps {
  section: ItemSection
  highlight?: boolean
  editable: boolean
  editing: boolean
  onEdit: () => void
  onClose: () => void
  item: LoadedItem
  onSaved: (item: LoadedItem) => void
  onReload: () => Promise<LoadedItem>
}

function DetailSection({
  section,
  highlight = false,
  editable,
  editing,
  onEdit,
  onClose,
  ...write
}: DetailSectionProps) {
  return (
    <section
      class={`detail-section${highlight ? ' detail-section-highlight' : ''}`}
      aria-label={section.title}
    >
      <div class="detail-section-head">
        <h3>{section.title}</h3>
        {editable && !editing && (
          <button
            type="button"
            class="button button-small"
            aria-label={`Upravit ${section.title}`}
            onClick={onEdit}
          >
            Upravit
          </button>
        )}
      </div>
      {editing ? (
        <SectionEditor {...write} title={section.title} body={section.body} onClose={onClose} />
      ) : section.body.trim() ? (
        <div
          class="markdown"
          // Obsah je vyčištěný přes DOMPurify v renderMarkdown().
          dangerouslySetInnerHTML={{ __html: renderMarkdown(section.body) }}
        />
      ) : (
        <p class="muted">Prázdné.</p>
      )}
    </section>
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
