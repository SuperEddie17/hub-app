import { useEffect, useMemo, useState } from 'preact/hooks'
import { STATUS_TITLES } from '../lib/board'
import { assignEpicColors, type EpicColor } from '../lib/epic-color'
import { summarizeEpics, type TaskSummary } from '../lib/epic-summary'
import { loadHierarchy, type Hierarchy } from '../lib/hierarchy'
import type { Project } from '../lib/projects'
import { EpicChip } from './EpicChip'
import { useHub } from './hub-context'
import { routeHref } from './route'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; hierarchy: Hierarchy }

/** Přehled Epiců projektu: barva, stav, priorita, postup a počty Tasků. */
export function EpicOverview({ project }: { project: Project }) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [hideDone, setHideDone] = useState(false)
  const [hideCancelled, setHideCancelled] = useState(true)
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
          message: error instanceof Error ? error.message : 'Epicy se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, project.slug, attempt])

  const data = useMemo(() => {
    if (load.status !== 'loaded') return null
    return { ...summarizeEpics(load.hierarchy), colors: assignEpicColors(load.hierarchy) }
  }, [load])
  const visible =
    data?.epics.filter(
      ({ epic }) =>
        !(hideDone && epic.status === 'done') && !(hideCancelled && epic.status === 'cancelled'),
    ) ?? []
  const hiddenCount = (data?.epics.length ?? 0) - visible.length

  return (
    <div class="epic-overview">
      <div class="board-toolbar">
        <span class="epic-overview-filters">
          <label class="check">
            <input
              type="checkbox"
              checked={hideDone}
              onChange={(e) => setHideDone(e.currentTarget.checked)}
            />
            <span>Skrýt hotové</span>
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={hideCancelled}
              onChange={(e) => setHideCancelled(e.currentTarget.checked)}
            />
            <span>Skrýt zrušené</span>
          </label>
        </span>
        <button
          type="button"
          class="button"
          onClick={() => setAttempt((n) => n + 1)}
          disabled={load.status === 'loading'}
        >
          Obnovit
        </button>
      </div>

      {load.status === 'loading' && <p class="muted">Načítám Epicy…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Epicy se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {data && (
        <>
          {data.epics.length === 0 && <p class="muted">Projekt zatím nemá žádné Epicy.</p>}
          {hiddenCount > 0 && <p class="muted epic-overview-hidden">Skryté Epicy: {hiddenCount}</p>}
          <ul class="epic-grid" aria-label="Epicy">
            {visible.map((summary) => (
              <EpicCard
                key={summary.epic.id}
                slug={project.slug}
                color={data.colors.get(summary.epic.id)}
                {...summary}
              />
            ))}
            {data.noEpic.counts.length > 0 && (
              <li class="epic-card epic-card-none">
                <h3 class="epic-card-title">Bez Epicu</h3>
                <SummaryBody summary={data.noEpic} />
                <a
                  class="button button-small"
                  href={routeHref({ name: 'hierarchy', slug: project.slug })}
                >
                  V Hierarchii
                </a>
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  )
}

interface EpicCardProps extends TaskSummary {
  slug: string
  epic: { id: string; title: string; status: string; priority: string }
  color: EpicColor | undefined
}

function EpicCard({ slug, epic, color, ...summary }: EpicCardProps) {
  return (
    <li
      class={`epic-card${color ? ` card-epic epic-${color}` : ''}`}
      data-id={epic.id}
      data-status={epic.status}
    >
      <div class="epic-card-head">
        <code class="card-id">{epic.id}</code>
        <span class="epic-card-status">{STATUS_TITLES[epic.status] ?? epic.status}</span>
        <span class={`priority priority-${epic.priority}`}>{epic.priority}</span>
      </div>
      <h3 class="epic-card-title">
        <a href={routeHref({ name: 'item', slug, id: epic.id })}>
          {color ? <EpicChip title={epic.title} color={color} /> : epic.title}
        </a>
      </h3>
      <SummaryBody summary={summary} />
      <a class="button button-small" href={routeHref({ name: 'board', slug, parent: epic.id })}>
        Na nástěnce
      </a>
    </li>
  )
}

function SummaryBody({ summary }: { summary: TaskSummary }) {
  const { progress, counts } = summary
  const ratio = progress.total ? progress.done / progress.total : 0
  return (
    <>
      <p class="epic-card-progress">
        <span
          class="progress"
          role="progressbar"
          aria-label="Hotové tasky"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <span style={{ width: `${ratio * 100}%` }} />
        </span>
        <span class="progress-text">
          {progress.done}/{progress.total} tasků hotovo
        </span>
      </p>
      {counts.length > 0 ? (
        <ul class="epic-card-counts" aria-label="Tasky podle stavu">
          {counts.map(({ status, count }) => (
            <li key={status} data-status={status}>
              {STATUS_TITLES[status] ?? status} <strong>{count}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p class="muted">Zatím bez tasků.</p>
      )}
    </>
  )
}
