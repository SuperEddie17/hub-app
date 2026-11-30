import { useEffect, useMemo, useState } from 'preact/hooks'
import { isConflict } from '../lib/github'
import { missingBeforeTodo, moveItem, moveTargets } from '../lib/move'
import type { Transition } from '../lib/workflow'
import { buildColumns, STATUS_TITLES } from '../lib/board'
import type { CreatedItem } from '../lib/create'
import { isWorkItem, KIND_LABEL } from '../lib/detail'
import { KindBadge } from '../ui/KindBadge'
import { assignEpicColors, epicColorOf, type EpicColor } from '../lib/epic-color'
import {
  buildHierarchy,
  loadHierarchyItems,
  descendantItems,
  groupByStory,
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
  /** `bug` = Bug board: kanban jen s Bugy. Výchozí je nástěnka Tasků. */
  kind?: 'task' | 'bug'
}

export function Board({ project, parent, kind = 'task' }: BoardProps) {
  const isBugBoard = kind === 'bug'
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [showCancelled, setShowCancelled] = useState(false)
  const [showGrouping, setShowGrouping] = useState(false)
  const [groupStories, setGroupStories] = useState(true)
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
              toHierarchyItem(kind, created.content, created.path, created.id),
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
    (!filterNode || isWorkItem(filterNode.item.kind))
  const scoped = useMemo(() => {
    if (!hierarchy) return null
    if (parent === undefined) return [...hierarchy.byId.values()].map((n) => n.item)
    if (noParent) return itemsWithoutParent(hierarchy)
    const node = hierarchy.byId.get(parent)
    return node && !isWorkItem(node.item.kind) ? descendantItems(node) : []
  }, [hierarchy, parent, noParent])

  const tasks = useMemo(() => (hierarchy ? allTasks(hierarchy) : []), [hierarchy])
  // Až po vykreslení nástěnky, paralelně a jen pro Claimy Agentů.
  const activity = useClaimActivity(tasks, attempt)
  const now = new Date()

  const columns = useMemo(() => {
    if (!hierarchy) return []
    const shown = (scoped ?? []).filter((i) =>
      isBugBoard ? i.kind === 'bug' : i.kind === 'task' || showGrouping,
    )
    return buildColumns(shown, { showCancelled })
  }, [hierarchy, scoped, showGrouping, showCancelled, isBugBoard])

  const setFilter = (id: string) =>
    navigate({
      name: isBugBoard ? 'bugs' : 'board',
      slug: project.slug,
      ...(id ? { parent: id } : {}),
    })
  const clearHref = routeHref({ name: isBugBoard ? 'bugs' : 'board', slug: project.slug })
  const captureParent =
    filterNode && !unknownFilter ? { id: filterNode.item.id, kind: filterNode.item.kind } : null

  return (
    <div class="board-wrap">
      <div class="board-toolbar">
        {hierarchy && (
          <ParentFilter hierarchy={hierarchy} value={parent ?? ''} onChange={setFilter} />
        )}
        {!isBugBoard && (
          <>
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
                checked={groupStories}
                onChange={(e) => setGroupStories(e.currentTarget.checked)}
              />
              <span>Seskupit podle Story</span>
            </label>
          </>
        )}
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

      {load.status === 'loading' && (
        <p class="muted">{isBugBoard ? 'Načítám bugy…' : 'Načítám tasky…'}</p>
      )}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>
            {isBugBoard ? 'Bugy' : 'Tasky'} se nepodařilo načíst. {load.message}
          </p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {hierarchy && (
        <div class="board" role="list" aria-label={isBugBoard ? 'Bug board' : 'Nástěnka'}>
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
                <QuickCapture
                  project={project}
                  kind={kind}
                  parent={captureParent}
                  onCreated={addCreated}
                />
              )}
              <ColumnCards
                tasks={column.tasks}
                hierarchy={hierarchy}
                colors={colors}
                slug={project.slug}
                grouped={groupStories && !isBugBoard}
                renderCard={(task, inGroup) => (
                  <Card
                    key={task.id}
                    task={task}
                    hierarchy={hierarchy}
                    colors={colors}
                    slug={project.slug}
                    inGroup={inGroup}
                    idle={claimIdle(activity.get(task.id), now)}
                    busy={moving.has(task.id)}
                    onMove={(transition) => void startMove(task, transition)}
                  />
                )}
              />
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

interface ColumnCardsProps {
  tasks: HierarchyItem[]
  hierarchy: Hierarchy
  colors: Map<string, EpicColor>
  slug: string
  grouped: boolean
  renderCard: (task: HierarchyItem, inGroup: boolean) => preact.ComponentChild
}

/**
 * Karty sloupce. Se seskupením jsou Tasky Story pod její hlavičkou, volné karty
 * (bez Story, Epicy a Story) pod skupinami. Hlavička Story je v každém sloupci,
 * kde má Story aspoň jeden Task, takže je vidět, ke které Story karta patří.
 */
function ColumnCards({ tasks, hierarchy, colors, slug, grouped, renderCard }: ColumnCardsProps) {
  const { groups, rest } = grouped ? groupByStory(tasks, hierarchy) : { groups: [], rest: tasks }
  return (
    <ul class="cards">
      {groups.map(({ story, tasks: children }) => {
        const epic = epicColorOf(hierarchy, colors, story.id)
        return (
          <li
            key={story.id}
            class={['story-group', epic && `story-group-epic epic-${epic.color}`]
              .filter(Boolean)
              .join(' ')}
            data-story={story.id}
          >
            <a class="story-group-head" href={routeHref({ name: 'item', slug, id: story.id })}>
              <span class="story-group-line">
                <span class="badge">{KIND_LABEL.story}</span>
                <span class="story-group-status">
                  {STATUS_TITLES[story.status] ?? story.status}
                </span>
              </span>
              <span class="story-group-title">{story.title}</span>
            </a>
            <ul class="cards story-group-cards">
              {children.map((task) => renderCard(task, true))}
            </ul>
          </li>
        )
      })}
      {rest.map((task) => renderCard(task, false))}
    </ul>
  )
}

function allTasks(hierarchy: Hierarchy): HierarchyItem[] {
  return [...hierarchy.byId.values()].map((n) => n.item).filter((i) => isWorkItem(i.kind))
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
  /** Karta je ve skupině své Story, název Story pak nese hlavička skupiny. */
  inGroup: boolean
  /** Zápis přesunu právě běží. */
  busy: boolean
  onMove: (transition: Transition) => void
}

function Card({ task, hierarchy, colors, slug, inGroup, idle, busy, onMove }: CardProps) {
  const blocked = task.blocked !== ''
  const node = hierarchy.byId.get(task.id)
  const parent = task.parent ? hierarchy.byId.get(task.parent) : undefined
  const issue = node?.item === task ? node.parentIssue : null
  const epic = node?.item === task ? epicColorOf(hierarchy, colors, task.id) : null
  const grouping = !isWorkItem(task.kind)
  const classes = [
    'card-task',
    task.kind === 'bug' && 'card-bug',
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
            {(grouping || task.kind === 'bug') && <KindBadge kind={task.kind} />}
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
              {parent.item.kind === 'story' && !inGroup && (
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
