import { useEffect, useState } from 'preact/hooks'
import type { Project } from '../lib/projects'
import { loadRoadmap } from '../lib/roadmap'
import { renderMarkdown } from '../ui/markdown'
import { useHub } from './hub-context'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; text: string | null }

/** Roadmapa projektu z `ROADMAP.md`, jen ke čtení (píše ji Owner). */
export function Roadmap({ project }: { project: Project }) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad((current) => (current.status === 'loaded' ? current : { status: 'loading' }))
    loadRoadmap(client, project.slug).then(
      (text) => !cancelled && setLoad({ status: 'loaded', text }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Roadmapu se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, project.slug, attempt])

  return (
    <div class="roadmap">
      <div class="board-toolbar">
        <span class="muted">ROADMAP.md, jen ke čtení</span>
        <button
          type="button"
          class="button"
          onClick={() => setAttempt((n) => n + 1)}
          disabled={load.status === 'loading'}
        >
          Obnovit
        </button>
      </div>

      {load.status === 'loading' && <p class="muted">Načítám Roadmapu…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Roadmapu se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      {load.status === 'loaded' &&
        (load.text?.trim() ? (
          <article
            class="markdown roadmap-body"
            aria-label="Roadmapa"
            // Obsah je vyčištěný přes DOMPurify v renderMarkdown().
            dangerouslySetInnerHTML={{ __html: renderMarkdown(load.text) }}
          />
        ) : (
          <p class="muted roadmap-empty">
            Projekt zatím nemá Roadmapu (ROADMAP.md). Píše ji Owner přímo v hubu.
          </p>
        ))}
    </div>
  )
}
