import { useCallback, useEffect, useState } from 'preact/hooks'
import { loadProjects, type Project } from '../lib/projects'
import { Board } from './Board'
import { useHub } from './hub-context'
import { ProjectPicker } from './ProjectPicker'
import { loadSelectedProject, saveSelectedProject } from './session'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; projects: Project[] }

/** Přihlášená část aplikace: výběr projektu a jeho obsah. */
export function Workspace() {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [selected, setSelected] = useState<string | null>(() => loadSelectedProject())
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    loadProjects(client).then(
      (projects) => {
        if (cancelled) return
        setLoad({ status: 'loaded', projects })
        // Zapamatovaný projekt mohl mezitím z hubu zmizet.
        setSelected((current) => {
          if (current && !projects.some((p) => p.slug === current)) {
            saveSelectedProject(null)
            return null
          }
          return current
        })
      },
      (error: unknown) => {
        if (!cancelled) {
          setLoad({
            status: 'error',
            message: error instanceof Error ? error.message : 'Projekty se nepodařilo načíst.',
          })
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [client, attempt])

  const select = useCallback((slug: string | null) => {
    saveSelectedProject(slug)
    setSelected(slug)
  }, [])

  if (load.status === 'loading') {
    return <p class="muted">Načítám projekty…</p>
  }

  if (load.status === 'error') {
    return (
      <div class="alert alert-error" role="alert">
        <p>Projekty se nepodařilo načíst. {load.message}</p>
        <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
          Zkusit znovu
        </button>
      </div>
    )
  }

  const project = load.projects.find((p) => p.slug === selected)

  if (!project) {
    return (
      <section>
        <h2 class="section-title">Projekty</h2>
        <ProjectPicker projects={load.projects} selected={selected} onSelect={select} />
      </section>
    )
  }

  return (
    <section>
      <nav class="subbar" aria-label="Navigace">
        <button type="button" class="button" onClick={() => select(null)}>
          ← Projekty
        </button>
        <h2 class="section-title">{project.title}</h2>
      </nav>
      <Board key={project.slug} project={project} />
    </section>
  )
}
