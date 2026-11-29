import { useEffect, useMemo, useState } from 'preact/hooks'
import { isConflict } from '../lib/github'
import { missingBeforeTodo, moveItem, moveTargets } from '../lib/move'
import type { Transition } from '../lib/workflow'
import { buildColumns, STATUS_TITLES } from '../lib/board'
import {
  activeFilterCount,
  applyFilters,
  EMPTY_FILTERS,
  NO_ASSIGNEE,
  type BoardFilters,
} from '../lib/board-filter'
import type { CreatedItem } from '../lib/create'
import { KIND_LABEL } from '../lib/detail'
import { assignEpicColors, epicColorOf, type EpicColor } from '../lib/epic-color'
import {
  buildHierarchy,
  loadHierarchyItems,
  descendantItems,
  itemsWithoutParent,
  NO_PARENT,
  parentOptions,
  toHierarchyItem,
  type Hierarchy,
  type HierarchyItem,
} from '../lib/hierarchy'
import type { Project } from '../lib/projects'
import { claimIdle, formatIdle } from '../lib/stale-claim'
import { useHub } from './hub-context'
import { MoveDialog, type MoveDialogState } from './MoveDialog'
import { useClaimActivity } from './use-claim-activity'
import { EpicChip } from './EpicChip'
import { QuickCapture } from './QuickCapture'
import { navigate, routeHref } from './route'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; items: HierarchyItem[] }

export interface BoardProps {
  project: Project
  /** ID Epicu nebo Story z URL; nástěnka pak ukáže jen Tasky pod ním. */
  parent?: string
  /** Filtry a hledání z URL. */
  filters?: BoardFilters
}

export function Board({ project, parent, filters = EMPTY_FILTERS }: BoardProps) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [showCancelled, setShowCancelled] = useState(false)
  const [showGrouping, setShowGrouping] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState<MoveDialogState | null>(null)
  const [moving, setMoving] = useState<ReadonlySet<string>>(new Set())
  const [moveProblem, setMoveProblem] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoad((current) => (current.status === 'loaded' ? current : { status: 'loading' }))
    // Epicy a Story jsou potřeba pro rodiče na kartách a pro filtr.
    loadHierarchyItems(client, project.slug).then(
      (items) => !cancelled && setLoad({ status: 'loaded', items }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Tasky se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, project.slug, attempt])

  // Založený nápad se ukáže hned, bez nového načítání nástěnky.
  const addCreated = (created: CreatedItem) =>
    setLoad((current) =>
      current.status === 'loaded'
        ? {
            status: 'loaded',
            items: [
              ...current.items.filter((i) => i.id !== created.id),
              toHierarchyItem('task', created.content, created.path, created.id),
            ],
          }
        : current,
    )

  /** Lokální přepis stavu karty (okamžitý přesun a návrat při chybě). */
  const patchItem = (id: string, patch: Partial<HierarchyItem>) =>
    setLoad((current) =>
      current.status === 'loaded'
        ? {
            status: 'loaded',
            items: current.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
          }
        : current,
    )
  const setBusy = (id: string, busy: boolean) =>
    setMoving((current) => {
      const next = new Set(current)
      if (busy) next.add(id)
      else next.delete(id)
      return next
    })

  /** Přesune kartu hned a zapíše jeden commit; při chybě nebo konfliktu ji vrátí. */
  async function performMove(item: HierarchyItem, transition: Transition, note?: string) {
    setDialog(null)
    setMoveProblem(null)
    const before = { status: item.status, assignee: item.assignee }
    patchItem(item.id, {
      status: transition.to,
      ...(transition.kind === 'release' ? { assignee: '' } : {}),
    })
    setBusy(item.id, true)
    try {
      await moveItem(client, {
        path: item.path,
        kind: item.kind,
        from: before.status,
        transition,
        note,
      })
    } catch (error) {
      patchItem(item.id, before)
      setMoveProblem(
        isConflict(error)
          ? `Položku ${item.id} mezitím změnil někdo jiný. Nic jsem nepřepsal a karta je zpět.`
          : `Položku ${item.id} se nepodařilo přesunout, karta je zpět. ${error instanceof Error ? error.message : String(error)}`,
      )
    } finally {
      setBusy(item.id, false)
    }
  }

  /** Vyžádá poznámku nebo potvrzení, kde to workflow chce; jinak přesune rovnou. */
  async function startMove(item: HierarchyItem, transition: Transition) {
    setMoveProblem(null)
    if (transition.requiresNote) {
      setDialog({ item, transition, missing: [] })
      return
    }
    if (item.status === 'refinement' && transition.to === 'todo') {
      setBusy(item.id, true)
      try {
        const file = await client.readFile(item.path)
        const missing = missingBeforeTodo(item.kind, item.status, transition.to, file.content)
        if (missing.length) {
          setDialog({ item, transition, missing })
          return
        }
      } catch (error) {
        setMoveProblem(
          `Položku ${item.id} se nepodařilo načíst. ${error instanceof Error ? error.message : String(error)}`,
        )
        return
      } finally {
        setBusy(item.id, false)
      }
    }
    await performMove(item, transition)
  }

  const hierarchy = useMemo(
    () => (load.status === 'loaded' ? buildHierarchy(load.items) : null),
    [load],
  )
  const colors = useMemo(
    () => (hierarchy ? assignEpicColors(hierarchy) : new Map<string, EpicColor>()),
    [hierarchy],
  )
  const noParent = parent === NO_PARENT
  const filterNode = parent && !noParent ? hierarchy?.byId.get(parent) : undefined
  // Filtr přijímá jen Epic nebo Story; jiné ID (Task, neznámé) je neplatný filtr.
  const unknownFilter =
    hierarchy !== null &&
    parent !== undefined &&
    !noParent &&
    (!filterNode || filterNode.item.kind === 'task')
  const scoped = useMemo(() => {
    if (!hierarchy) return null
    if (parent === undefined) return [...hierarchy.byId.values()].map((n) => n.item)
    if (noParent) return itemsWithoutParent(hierarchy)
    const node = hierarchy.byId.get(parent)
    return node && node.item.kind !== 'task' ? descendantItems(node) : []
  }, [hierarchy, parent, noParent])

  const tasks = useMemo(() => (hierarchy ? allTasks(hierarchy) : []), [hierarchy])
  // Až po vykreslení nástěnky, paralelně a jen pro Claimy Agentů.
  const activity = useClaimActivity(tasks, attempt)
  const now = new Date()

  const columns = useMemo(() => {
    if (!hierarchy) return []
    const shown = (scoped ?? []).filter((i) => showGrouping || i.kind === 'task')
    return buildColumns(applyFilters(shown, filters), { showCancelled })
  }, [hierarchy, scoped, showGrouping, showCancelled, filters])

  const filterCount = activeFilterCount(filters)
  const shownCount = columns.reduce((n, c) => n + c.tasks.length, 0)
  /** Přejde na nástěnku se změněným filtrem; psaní hledání nezakládá záznamy v historii. */
  const go = (next: { parent?: string; filters?: BoardFilters }, replace = false) => {
    const f = next.filters ?? filters
    const p = 'parent' in next ? next.parent : parent
    navigate(
      {
        name: 'board',
        slug: project.slug,
        ...(p ? { parent: p } : {}),
        ...(activeFilterCount(f) ? { filters: f } : {}),
      },
      { replace },
    )
  }
  const setFilter = (id: string) => go({ parent: id })
  const clearHref = routeHref({ name: 'board', slug: project.slug })
  const captureParent =
    filterNode && !unknownFilter ? { id: filterNode.item.id, kind: filterNode.item.kind } : null

  return (
    <div class="board-wrap">
      <div class="board-toolbar">
        {hierarchy && (
          <ParentFilter hierarchy={hierarchy} value={parent ?? ''} onChange={setFilter} />
        )}
        <FilterBar
          items={scoped ?? []}
          filters={filters}
          onChange={(f, replace) => go({ filters: f }, replace)}
        />
        <label class="check">
          <input
            type="checkbox"
            checked={showGrouping}
            onChange={(e) => setShowGrouping(e.currentTarget.checked)}
          />
          <span>Zobrazit Epicy a Story</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={showCancelled}
            onChange={(e) => setShowCancelled(e.currentTarget.checked)}
          />
          <span>Zobrazit zrušené</span>
        </label>
        <button
          type="button"
          class="button"
          onClick={() => setAttempt((n) => n + 1)}
          disabled={load.status === 'loading'}
        >
          Obnovit
        </button>
      </div>

      {filterNode && !unknownFilter && (
        <p class="board-filter">
          <span>
            Jen {KIND_LABEL[filterNode.item.kind]}{' '}
            <a href={routeHref({ name: 'item', slug: project.slug, id: filterNode.item.id })}>
              {filterNode.item.title}
            </a>
          </span>
          <a class="button button-small" href={clearHref}>
            Zrušit filtr
          </a>
        </p>
      )}

      {noParent && (
        <p class="board-filter">
          <span>Jen položky bez Epicu a Story</span>
          <a class="button button-small" href={clearHref}>
            Zrušit filtr
          </a>
        </p>
      )}

      {unknownFilter && (
        <div class="alert alert-warning board-filter" role="alert">
          <span>Filtr {parent}: Epic ani Story s tímto ID v projektu není.</span>
          <a class="button button-small" href={clearHref}>
            Zrušit filtr
          </a>
        </div>
      )}

      {moveProblem && (
        <div class="alert alert-error board-filter" role="alert">
          <span>{moveProblem}</span>
          <button
            type="button"
            class="button button-small"
            onClick={() => {
              setMoveProblem(null)
              setAttempt((n) => n + 1)
            }}
          >
            Načíst znovu
          </button>
        </div>
      )}

      {dialog && (
        <MoveDialog
          state={dialog}
          onConfirm={(note) => void performMove(dialog.item, dialog.transition, note)}
          onCancel={() => setDialog(null)}
        />
      )}

      {load.status === 'loading' && <p class="muted">Načítám tasky…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Tasky se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {hierarchy && filterCount > 0 && shownCount === 0 && (
        <p class="board-filter" role="status">
          <span>Žádná karta neodpovídá filtrům.</span>
          <button
            type="button"
            class="button button-small"
            onClick={() => go({ filters: EMPTY_FILTERS })}
          >
            Zrušit filtry
          </button>
        </p>
      )}

      {hierarchy && (
        <div class="board" role="list" aria-label="Nástěnka">
          {columns.map((column) => (
            <section
              key={column.status}
              class="column"
              role="listitem"
              aria-label={column.title}
              data-status={column.status}
            >
              <h3 class="column-title">
                {column.title}
                <span class="column-count">{column.tasks.length}</span>
              </h3>
              {column.status === 'refinement' && project.key && (
                <QuickCapture project={project} parent={captureParent} onCreated={addCreated} />
              )}
              <ul class="cards">
                {column.tasks.map((task) => (
                  <Card
                    key={task.id}
                    task={task}
                    hierarchy={hierarchy}
                    colors={colors}
                    slug={project.slug}
                    idle={claimIdle(activity.get(task.id), now)}
                    busy={moving.has(task.id)}
                    onMove={(transition) => void startMove(task, transition)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

interface FilterBarProps {
  items: HierarchyItem[]
  filters: BoardFilters
  onChange: (filters: BoardFilters, replace?: boolean) => void
}

/** Hledání (název, ID) a výběr priority, labelu a assignee; stav je v URL. */
function FilterBar({ items, filters, onChange }: FilterBarProps) {
  const labels = [...new Set([...items.flatMap((i) => i.labels ?? []), ...filters.label])].sort()
  const assignees = [
    ...new Set([...items.map((i) => i.assignee).filter(Boolean), ...filters.assignee]),
  ]
    .filter((a) => a !== NO_ASSIGNEE)
    .sort()
  const priorities = ['high', 'medium', 'low'] as const
  const [open, setOpen] = useState(false)
  // Na telefonu jsou výběry sbalené; hledání a čipy zůstávají vidět.
  const selectCount = [filters.priority, filters.label, filters.assignee].filter(
    (v) => v.length,
  ).length
  const chips: { key: string; text: string; remove: () => void }[] = [
    ...filters.priority.map((v) => ({
      key: `priority:${v}`,
      text: `Priorita: ${v}`,
      remove: () => onChange({ ...filters, priority: filters.priority.filter((x) => x !== v) }),
    })),
    ...filters.label.map((v) => ({
      key: `label:${v}`,
      text: `Label: ${v}`,
      remove: () => onChange({ ...filters, label: filters.label.filter((x) => x !== v) }),
    })),
    ...filters.assignee.map((v) => ({
      key: `assignee:${v}`,
      text: `Assignee: ${v === NO_ASSIGNEE ? 'nepřiřazeno' : v}`,
      remove: () => onChange({ ...filters, assignee: filters.assignee.filter((x) => x !== v) }),
    })),
  ]
  return (
    <div class="filter-bar">
      <div class="filter-main">
        <label class="filter-search">
          <span class="visually-hidden">Hledat podle názvu nebo ID</span>
          <input
            type="search"
            placeholder="Hledat název, ID"
            value={filters.q}
            onInput={(e) => onChange({ ...filters, q: e.currentTarget.value }, true)}
          />
        </label>
        <button
          type="button"
          class="button filter-toggle"
          aria-expanded={open}
          aria-controls="filter-selects"
          onClick={() => setOpen((o) => !o)}
        >
          Filtry{selectCount > 0 ? ` (${selectCount})` : ''}
        </button>
      </div>
      <div id="filter-selects" class={`filter-selects${open ? ' filter-selects-open' : ''}`}>
        <FilterSelect
          label="Priorita"
          all="Všechny priority"
          values={filters.priority}
          options={priorities.map((p) => [p, p])}
          onChange={(v) => onChange({ ...filters, priority: v as BoardFilters['priority'] })}
        />
        <FilterSelect
          label="Label"
          all="Všechny labely"
          values={filters.label}
          options={labels.map((l) => [l, l])}
          onChange={(v) => onChange({ ...filters, label: v })}
        />
        <FilterSelect
          label="Assignee"
          all="Všichni assignee"
          values={filters.assignee}
          options={[
            [NO_ASSIGNEE, 'Nepřiřazeno'],
            ...assignees.map((a): [string, string] => [a, a]),
          ]}
          onChange={(v) => onChange({ ...filters, assignee: v })}
        />
      </div>
      {chips.length > 0 && (
        <ul class="filter-chips" aria-label="Aktivní filtry">
          {chips.map((chip) => (
            <li key={chip.key}>
              <button
                type="button"
                class="filter-chip"
                aria-label={`Zrušit filtr ${chip.text}`}
                onClick={chip.remove}
              >
                {chip.text} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface FilterSelectProps {
  label: string
  all: string
  values: string[]
  options: [string, string][]
  onChange: (values: string[]) => void
}

function FilterSelect({ label, all, values, options, onChange }: FilterSelectProps) {
  // Více hodnot z URL umí ukázat jen shrnutí; výběrem jedné hodnoty se nahradí.
  const multiple = values.length > 1
  return (
    <label class="board-filter-select">
      <span class="visually-hidden">Filtr: {label}</span>
      <select
        value={multiple ? '__multi' : (values[0] ?? '')}
        onChange={(e) => {
          const v = e.currentTarget.value
          if (v !== '__multi') onChange(v ? [v] : [])
        }}
      >
        <option value="">{all}</option>
        {multiple && <option value="__multi">{`${label}: ${values.length} hodnoty`}</option>}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

function allTasks(hierarchy: Hierarchy): HierarchyItem[] {
  return [...hierarchy.byId.values()].map((n) => n.item).filter((i) => i.kind === 'task')
}

interface ParentFilterProps {
  hierarchy: Hierarchy
  value: string
  onChange: (id: string) => void
}

/** Výběr Epicu nebo Story; Story Epicu jsou odsazené pod ním. */
function ParentFilter({ hierarchy, value, onChange }: ParentFilterProps) {
  const options = parentOptions(hierarchy)
  if (!options.length) return null
  const known = value === NO_PARENT || options.some((o) => o.id === value)
  return (
    <label class="board-filter-select">
      <span class="visually-hidden">Filtr podle Epicu nebo Story</span>
      <select value={known ? value : ''} onChange={(e) => onChange(e.currentTarget.value)}>
        <option value="">Všechny Epicy a Story</option>
        <option value={NO_PARENT}>Bez Epicu a Story</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {`${o.depth ? '   └ ' : ''}${KIND_LABEL[o.kind]}: ${o.title}`}
          </option>
        ))}
      </select>
    </label>
  )
}

interface CardProps {
  task: HierarchyItem
  hierarchy: Hierarchy
  colors: Map<string, EpicColor>
  slug: string
  /** Doba nečinnosti zaseklého Claimu, jinak `null`. */
  idle: number | null
  /** Zápis přesunu právě běží. */
  busy: boolean
  onMove: (transition: Transition) => void
}

function Card({ task, hierarchy, colors, slug, idle, busy, onMove }: CardProps) {
  const blocked = task.blocked !== ''
  const node = hierarchy.byId.get(task.id)
  const parent = task.parent ? hierarchy.byId.get(task.parent) : undefined
  const issue = node?.item === task ? node.parentIssue : null
  const epic = node?.item === task ? epicColorOf(hierarchy, colors, task.id) : null
  const grouping = task.kind !== 'task'
  const classes = [
    'card-task',
    blocked && 'card-blocked',
    idle !== null && 'card-stale',
    epic && `card-epic epic-${epic.color}`,
    busy && 'card-moving',
  ]
  const targets = moveTargets(task)
  return (
    <li class={classes.filter(Boolean).join(' ')} data-id={task.id}>
      <a class="card-link" href={routeHref({ name: 'item', slug, id: task.id })}>
        <div class="card-head">
          <span class="card-id-line">
            {grouping && <span class="badge">{KIND_LABEL[task.kind]}</span>}
            <code class="card-id">{task.id}</code>
          </span>
          <span class={`priority priority-${task.priority}`}>{task.priority}</span>
        </div>
        <p class="card-title">{task.title}</p>
        {task.parent &&
          (parent && !issue && epic ? (
            // Epic a přímý rodič v jednom řádku: [● Epic] · Story Název.
            <p class="card-parent card-parent-line">
              <EpicChip title={epic.epic.title} color={epic.color} />
              {parent.item.kind === 'story' && (
                <span>
                  · <span class="card-parent-kind">Story</span> {parent.item.title}
                </span>
              )}
            </p>
          ) : parent && !issue ? (
            <p class="card-parent">
              <span class="card-parent-kind">{KIND_LABEL[parent.item.kind]}</span>{' '}
              {parent.item.title}
            </p>
          ) : (
            <p class="card-parent card-parent-invalid" title={issue?.message}>
              Neplatný rodič: {task.parent}
            </p>
          ))}
        {task.assignee && <p class="card-assignee">{task.assignee}</p>}
        {idle !== null && (
          <p class="card-stale-claim">
            <strong>Zaseklý Claim</strong> · bez aktivity {formatIdle(idle)}
          </p>
        )}
        {blocked && (
          <p class="card-blocked-reason">
            <strong>Blokováno:</strong> {task.blocked}
          </p>
        )}
      </a>
      {targets.length > 0 && (
        <label class="card-move">
          <span class="visually-hidden">Přesunout kartu {task.id} do</span>
          <select
            value=""
            disabled={busy}
            onChange={(e) => {
              const target = targets.find((t) => t.to === e.currentTarget.value)
              e.currentTarget.value = ''
              if (target) onMove(target)
            }}
          >
            <option value="">Přesunout do…</option>
            {targets.map((t) => (
              <option key={t.to} value={t.to}>
                {STATUS_TITLES[t.to] ?? t.to}
                {t.kind === 'release' ? ' (uvolnit Claim)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </li>
  )
}
