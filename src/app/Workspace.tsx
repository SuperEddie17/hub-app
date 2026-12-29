import { useEffect, useRef, useState } from 'preact/hooks'
import { loadProjects, withProject, type Project } from '../lib/projects'
import { BugIcon } from '../ui/KindBadge'
import { Board } from './Board'
import { EpicOverview } from './EpicOverview'
import { Hierarchy } from './Hierarchy'
import { useHub } from './hub-context'
import { ItemDetail } from './ItemDetail'
import { NewItem } from './NewItem'
import { NewProject } from './NewProject'
import { ProjectPicker } from './ProjectPicker'
import { Roadmap } from './Roadmap'
import { navigate, routeHref, useRoute } from './route'
import { loadSelectedProject, saveSelectedProject } from './session'

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; projects: Project[] }

/** Přihlášená část aplikace: výběr projektu, nástěnka a detail položky. */
export function Workspace() {
  const { client } = useHub()
  const { route, isEmpty } = useRoute()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  /** Právě založený projekt; doplní se do seznamu, kdyby ho GitHub ještě nevracel. */
  const created = useRef<Project | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    loadProjects(client).then(
      (projects) =>
        !cancelled &&
        setLoad({ status: 'loaded', projects: withProject(projects, created.current) }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Projekty se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, attempt])

  const projects = load.status === 'loaded' ? load.projects : null
  const slug = route.name === 'projects' || route.name === 'new-project' ? null : route.slug
  const project = projects?.find((p) => p.slug === slug) ?? null

  useEffect(() => {
    if (!projects) return
    // Bez adresy v URL se otevře naposledy vybraný projekt, pokud v hubu pořád je.
    if (isEmpty) {
      const remembered = loadSelectedProject()
      if (remembered && projects.some((p) => p.slug === remembered)) {
        navigate({ name: 'board', slug: remembered }, { replace: true })
      } else if (remembered) {
        saveSelectedProject(null)
      }
      return
    }
    if (route.name === 'projects') saveSelectedProject(null)
    else if (project) saveSelectedProject(project.slug)
  }, [projects, isEmpty, route.name, project])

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

  if (route.name === 'new-project') {
    return (
      <NewProject
        projects={load.projects}
        onCreated={(project) => {
          // Nový projekt je v seznamu hned, ať se nástěnka otevře bez mezikroku.
          // Seznam se pak obnoví z hubu na pozadí. Zpět z nástěnky vede na
          // projekty, ne do formuláře.
          created.current = project
          setLoad({ status: 'loaded', projects: withProject(load.projects, project) })
          navigate({ name: 'board', slug: project.slug }, { replace: true })
          loadProjects(client).then(
            (projects) => setLoad({ status: 'loaded', projects: withProject(projects, project) }),
            () => {
              // Obnovení se nepovedlo; seznam s doplněným projektem stačí.
            },
          )
        }}
      />
    )
  }

  if (route.name === 'projects') {
    return (
      <section>
        <nav class="subbar" aria-label="Navigace">
          <h2 class="section-title">Projekty</h2>
          <span class="subbar-spacer" />
          <a
            class="button button-primary"
            href={routeHref({ name: 'new-project' })}
            aria-label="Nový projekt"
          >
            + Nový<span class="wide-only"> projekt</span>
          </a>
        </nav>
        <ProjectPicker
          projects={load.projects}
          selected={null}
          onSelect={(s) => navigate({ name: 'board', slug: s })}
        />
      </section>
    )
  }

  if (!project) {
    return (
      <div class="alert alert-error" role="alert">
        <p>Projekt {route.slug} v hubu není.</p>
        <a class="button" href={routeHref({ name: 'projects' })}>
          ← Projekty
        </a>
      </div>
    )
  }

  if (route.name === 'item') {
    return <ItemDetail key={route.id} project={project} id={route.id} />
  }

  if (route.name === 'new') {
    return <NewItem key={project.slug} project={project} />
  }

  const view = route.name
  return (
    <section>
      <nav class="subbar" aria-label="Navigace">
        <a class="button" href={routeHref({ name: 'projects' })}>
          ← Projekty
        </a>
        <h2 class="section-title">{project.title}</h2>
        <span class="subbar-spacer" />
        <a
          class="button button-primary"
          href={routeHref({ name: 'new', slug: project.slug })}
          aria-label="Nová položka"
        >
          + Nová<span class="wide-only"> položka</span>
        </a>
      </nav>
      <nav class="view-tabs" aria-label="Pohled na projekt">
        <a
          class="view-tab"
          href={routeHref({ name: 'board', slug: project.slug })}
          aria-current={view === 'board' ? 'page' : undefined}
        >
          Nástěnka
        </a>
        <a
          class="view-tab"
          href={routeHref({ name: 'epics', slug: project.slug })}
          aria-current={view === 'epics' ? 'page' : undefined}
        >
          Epicy
        </a>
        <a
          class="view-tab view-tab-bug"
          href={routeHref({ name: 'bugs', slug: project.slug })}
          aria-current={view === 'bugs' ? 'page' : undefined}
        >
          <BugIcon />
          Bug board
        </a>
        <a
          class="view-tab"
          href={routeHref({ name: 'hierarchy', slug: project.slug })}
          aria-current={view === 'hierarchy' ? 'page' : undefined}
        >
          Hierarchie
        </a>
        <a
          class="view-tab"
          href={routeHref({ name: 'roadmap', slug: project.slug })}
          aria-current={view === 'roadmap' ? 'page' : undefined}
        >
          Roadmapa
        </a>
      </nav>
      {route.name === 'hierarchy' && <Hierarchy key={project.slug} project={project} />}
      {route.name === 'epics' && <EpicOverview key={project.slug} project={project} />}
      {route.name === 'roadmap' && <Roadmap key={project.slug} project={project} />}
      {route.name === 'board' && (
        <Board key={project.slug} project={project} parent={route.parent} />
      )}
      {route.name === 'bugs' && (
        <Board key={`${project.slug}:bugs`} project={project} kind="bug" parent={route.parent} />
      )}
    </section>
  )
}
