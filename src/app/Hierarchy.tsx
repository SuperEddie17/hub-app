import { useEffect, useMemo, useState } from 'preact/hooks'
import { STATUS_TITLES } from '../lib/board'
import { isWorkItem } from '../lib/detail'
import { KindBadge } from '../ui/KindBadge'
import { assignEpicColors, type EpicColor } from '../lib/epic-color'
import {
  filterTree,
  loadHierarchy,
  type Hierarchy as HierarchyData,
  type Progress,
  type TreeNode,
} from '../lib/hierarchy'
import type { Project } from '../lib/projects'
import { useHub } from './hub-context'
import { routeHref } from './route'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; hierarchy: HierarchyData }

/** Přehled projektu jako strom Epic → Story → Task s postupem. */
export function Hierarchy({ project }: { project: Project }) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [hideClosed, setHideClosed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad((current) => (current.status === 'loaded' ? current : { status: 'loading' }))
    loadHierarchy(client, project.slug).then(
      (hierarchy) => !cancelled && setLoad({ status: 'loaded', hierarchy }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Hierarchii se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, project.slug, attempt])

  const tree = useMemo(
    () => (load.status === 'loaded' ? filterTree(load.hierarchy.roots, { hideClosed }) : []),
    [load, hideClosed],
  )
  const colors = useMemo(
    () =>
      load.status === 'loaded' ? assignEpicColors(load.hierarchy) : new Map<string, EpicColor>(),
    [load],
  )
  const epics = tree.filter((n) => n.item.kind === 'epic')
  const loose = tree.filter((n) => n.item.kind !== 'epic')

  return (
    <div class="hierarchy">
      <div class="board-toolbar">
        <label class="check">
          <input
            type="checkbox"
            checked={hideClosed}
            onChange={(e) => setHideClosed(e.currentTarget.checked)}
          />
          <span>Skrýt hotové a zrušené</span>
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

      {load.status === 'loading' && <p class="muted">Načítám hierarchii…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Hierarchii se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {load.status === 'loaded' && (
        <>
          <section class="tree-section" aria-label="Epicy">
            <h3 class="tree-section-title">Epicy</h3>
            {epics.length ? (
              <TreeList nodes={epics} slug={project.slug} colors={colors} />
            ) : (
              <p class="muted">Žádné{hideClosed ? ' otevřené' : ''} Epicy.</p>
            )}
          </section>
          <section class="tree-section" aria-label="Bez rodiče">
            <h3 class="tree-section-title">Bez rodiče</h3>
            {loose.length ? (
              <TreeList nodes={loose} slug={project.slug} colors={colors} />
            ) : (
              <p class="muted">Všechno má rodiče.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

interface TreeProps {
  slug: string
  colors: Map<string, EpicColor>
}

function TreeList({ nodes, slug, colors }: TreeProps & { nodes: TreeNode[] }) {
  return (
    <ul class="tree">
      {nodes.map((node) => (
        <li
          key={`${node.item.kind}:${node.item.id}`}
          class={`tree-node tree-${node.item.kind}`}
          data-id={node.item.id}
          data-status={node.item.status}
        >
          <Row node={node} slug={slug} colors={colors} />
          {node.children.length > 0 && (
            <TreeList nodes={node.children} slug={slug} colors={colors} />
          )}
        </li>
      ))}
    </ul>
  )
}

function Row({ node, slug, colors }: TreeProps & { node: TreeNode }) {
  const { item, progress, taskProgress, parentIssue } = node
  const color = item.kind === 'epic' ? colors.get(item.id) : undefined
  const isTask = isWorkItem(item.kind)
  // U Epicu se Story je postup všech Tasků jiný než postup přímých dětí.
  const showTasks =
    item.kind === 'epic' &&
    progress &&
    taskProgress &&
    taskProgress.total > 0 &&
    (taskProgress.done !== progress.done || taskProgress.total !== progress.total)

  return (
    <a
      class={[
        'tree-row',
        item.kind === 'bug' && 'tree-row-bug',
        item.blocked && 'tree-row-blocked',
        color && `tree-row-epic epic-${color}`,
      ]
        .filter(Boolean)
        .join(' ')}
      data-color={color}
      href={routeHref({ name: 'item', slug, id: item.id })}
    >
      <span class="tree-main">
        <KindBadge kind={item.kind} />
        <code class="tree-id">{item.id}</code>
        <span class="tree-title">{item.title}</span>
      </span>
      <span class="tree-meta">
        <span class="tree-status">{STATUS_TITLES[item.status] ?? item.status}</span>
        {!isTask && <span class={`priority priority-${item.priority}`}>{item.priority}</span>}
        {progress && <ProgressBadge label="Děti" progress={progress} />}
        {showTasks && <ProgressBadge label="Tasky" progress={taskProgress} />}
        {isTask && item.assignee && <span class="tree-assignee">{item.assignee}</span>}
      </span>
      {isTask && item.blocked && (
        <span class="tree-blocked">
          <strong>Blokováno:</strong> {item.blocked}
        </span>
      )}
      {parentIssue && <span class="tree-issue">{parentIssue.message}</span>}
    </a>
  )
}

function ProgressBadge({ label, progress }: { label: string; progress: Progress }) {
  const ratio = progress.total ? progress.done / progress.total : 0
  return (
    <span class="tree-progress" title={`${label}: ${progress.done} z ${progress.total} hotovo`}>
      <span class="visually-hidden">{label}: </span>
      <span class="tree-progress-bar" aria-hidden="true">
        <span style={{ width: `${ratio * 100}%` }} />
      </span>
      {progress.done}/{progress.total}
    </span>
  )
}
