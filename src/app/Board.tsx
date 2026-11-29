import { useEffect, useMemo, useState } from 'preact/hooks'
import { buildColumns, loadTasks, toTaskCard, type TaskCard } from '../lib/board'
import type { CreatedItem } from '../lib/create'
import type { Project } from '../lib/projects'
import { useHub } from './hub-context'
import { QuickCapture } from './QuickCapture'
import { routeHref } from './route'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; tasks: TaskCard[] }

export function Board({ project }: { project: Project }) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [showCancelled, setShowCancelled] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad((current) => (current.status === 'loaded' ? current : { status: 'loading' }))
    loadTasks(client, project.slug).then(
      (tasks) => !cancelled && setLoad({ status: 'loaded', tasks }),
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
            tasks: [
              ...current.tasks.filter((t) => t.id !== created.id),
              toTaskCard(created.content, created.path, created.id),
            ],
          }
        : current,
    )

  const columns = useMemo(
    () => (load.status === 'loaded' ? buildColumns(load.tasks, { showCancelled }) : []),
    [load, showCancelled],
  )

  return (
    <div class="board-wrap">
      <div class="board-toolbar">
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

      {load.status === 'loading' && <p class="muted">Načítám tasky…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Tasky se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {load.status === 'loaded' && (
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
                <QuickCapture project={project} onCreated={addCreated} />
              )}
              <ul class="cards">
                {column.tasks.map((task) => (
                  <Card key={task.id} task={task} slug={project.slug} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function Card({ task, slug }: { task: TaskCard; slug: string }) {
  const blocked = task.blocked !== ''
  return (
    <li class={`card-task${blocked ? ' card-blocked' : ''}`} data-id={task.id}>
      <a class="card-link" href={routeHref({ name: 'item', slug, id: task.id })}>
        <div class="card-head">
          <code class="card-id">{task.id}</code>
          <span class={`priority priority-${task.priority}`}>{task.priority}</span>
        </div>
        <p class="card-title">{task.title}</p>
        {task.assignee && <p class="card-assignee">{task.assignee}</p>}
        {blocked && (
          <p class="card-blocked-reason">
            <strong>Blokováno:</strong> {task.blocked}
          </p>
        )}
      </a>
    </li>
  )
}
