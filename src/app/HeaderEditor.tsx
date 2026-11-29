import { useState } from 'preact/hooks'
import type { ParentRef } from '../lib/create'
import {
  editLabels,
  editParent,
  editPriority,
  editTitle,
  PRIORITIES,
  type EditableField,
} from '../lib/edit'
import { parseList } from '../lib/item'
import type { AppliedTransition } from '../lib/workflow'
import { ParentPicker } from './ParentPicker'
import { fieldGuard } from '../lib/retry'
import { problemProps, useItemWrite, WriteProblemView, type ItemWriteOptions } from './item-write'

export interface HeaderEditorProps extends ItemWriteOptions {
  slug: string
}

const SAVE_LABEL: Record<EditableField, string> = {
  title: 'Uložit název',
  priority: 'Uložit prioritu',
  labels: 'Uložit labels',
  parent: 'Uložit rodiče',
}

/** Rozepsané hodnoty; `undefined` = pole nikdo neměnil, ukazuje se hodnota ze souboru. */
interface Drafts {
  title?: string
  priority?: string
  labels?: string
  parent?: ParentRef | null
}

/**
 * Úprava title, priority, labels a parent z detailu. Každé pole se ukládá zvlášť,
 * jedna úprava = jeden commit. Pole workflow (status, assignee, claimed-at, blocked, pr)
 * tu nejsou, na ně jsou akce.
 */
export function HeaderEditor(props: HeaderEditorProps) {
  const { item, slug } = props
  const { fields, heading } = item.parsed
  const [drafts, setDrafts] = useState<Drafts>({})
  const writer = useItemWrite(props)
  const { busy, run } = writer

  const current = {
    title: fields.title || heading || '',
    priority: fields.priority ?? '',
    labels: parseList(fields.labels ?? '').join(', '),
    parent: fields.parent ?? '',
  }
  const title = drafts.title ?? current.title
  const priority = drafts.priority ?? current.priority
  const labels = drafts.labels ?? current.labels
  const parentId = drafts.parent === undefined ? current.parent : (drafts.parent?.id ?? '')

  const set = <K extends keyof Drafts>(key: K, value: Drafts[K]) =>
    setDrafts((d) => ({ ...d, [key]: value }))

  function save(
    field: EditableField,
    prepare: (content: string, date: string) => AppliedTransition,
  ) {
    void run(prepare, {
      label: SAVE_LABEL[field],
      guard: fieldGuard(field),
      // Po uložení se pole vrátí k hodnotě ze souboru (už nové).
      onDone: () => setDrafts(({ [field]: _, ...rest }) => rest),
    })
  }

  const onSubmit =
    (field: EditableField, prepare: (content: string, date: string) => AppliedTransition) =>
    (e: Event) => {
      e.preventDefault()
      save(field, prepare)
    }

  return (
    <section class="status-panel header-editor" aria-label="Úprava hlavičky">
      <h3>Úprava hlavičky</h3>

      <form class="edit-row" onSubmit={onSubmit('title', (c, d) => editTitle(c, title, d))}>
        <label class="field">
          <span>Název</span>
          <input
            name="title"
            value={title}
            onInput={(e) => set('title', e.currentTarget.value)}
            disabled={busy}
            required
          />
        </label>
        <button
          type="submit"
          class="button"
          aria-label="Uložit název"
          disabled={busy || title.trim() === current.title}
        >
          Uložit
        </button>
      </form>

      <form
        class="edit-row"
        onSubmit={onSubmit('priority', (c, d) => editPriority(c, priority, d))}
      >
        <label class="field">
          <span>Priorita</span>
          <select
            name="priority"
            value={priority}
            onChange={(e) => set('priority', e.currentTarget.value)}
            disabled={busy}
          >
            {!PRIORITIES.some((p) => p === priority) && (
              <option value={priority}>{priority || '—'}</option>
            )}
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          class="button"
          aria-label="Uložit prioritu"
          disabled={busy || priority === current.priority}
        >
          Uložit
        </button>
      </form>

      <form class="edit-row" onSubmit={onSubmit('labels', (c, d) => editLabels(c, labels, d))}>
        <label class="field">
          <span>
            Labels <span class="field-hint">(oddělené čárkou)</span>
          </span>
          <input
            name="labels"
            value={labels}
            onInput={(e) => set('labels', e.currentTarget.value)}
            disabled={busy}
            autocapitalize="off"
            spellcheck={false}
          />
        </label>
        <button
          type="submit"
          class="button"
          aria-label="Uložit labels"
          disabled={busy || labels === current.labels}
        >
          Uložit
        </button>
      </form>

      {item.kind !== 'epic' && (
        <form
          class="edit-row"
          onSubmit={onSubmit('parent', (c, d) =>
            editParent(c, item.kind, drafts.parent ?? null, d),
          )}
        >
          <ParentPicker
            slug={slug}
            childKind={item.kind}
            value={parentId}
            onChange={(parent) => set('parent', parent && { id: parent.id, kind: parent.kind })}
            disabled={busy}
            exclude={[item.id]}
          />
          <button
            type="submit"
            class="button"
            aria-label="Uložit rodiče"
            disabled={busy || drafts.parent === undefined || parentId === current.parent}
          >
            Uložit
          </button>
        </form>
      )}

      <WriteProblemView {...problemProps(writer)} kept="rozepsané hodnoty zůstanou" />
    </section>
  )
}
