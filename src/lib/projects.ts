import { GitHubError, type GitHubClient } from './github'
import { parseItem } from './item'

export const PROJECTS_DIR = 'projects'

export type ProjectStatus = 'active' | 'paused' | 'archived' | 'unknown'

export interface Project {
  /** Název složky v `projects/`, např. `hub-app`. */
  slug: string
  /** Klíč projektu z `PROJECT.md`, např. `hub`. */
  key: string
  title: string
  status: ProjectStatus
  /** Výchozí repo s kódem, nebo `''`. */
  repo: string
}

const STATUS_ORDER: Record<ProjectStatus, number> = {
  active: 0,
  paused: 1,
  archived: 2,
  unknown: 3,
}

export function toProjectStatus(value: string | undefined): ProjectStatus {
  return value === 'active' || value === 'paused' || value === 'archived' ? value : 'unknown'
}

/** Načte všechny projekty hubu z `projects/<slug>/PROJECT.md`. */
export async function loadProjects(client: GitHubClient): Promise<Project[]> {
  const entries = await client.listDir(PROJECTS_DIR)
  const dirs = entries.filter((entry) => entry.type === 'dir')
  const projects = await Promise.all(dirs.map((dir) => loadProject(client, dir.name)))
  return sortProjects(projects)
}

/** Seřadí projekty: aktivní → pozastavené → archivované, pak podle názvu. Vrací nové pole. */
export function sortProjects(projects: readonly Project[]): Project[] {
  return [...projects].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.title.localeCompare(b.title, 'cs'),
  )
}

/**
 * Seznam projektů s jistotou obsahující `project` (např. právě založený, který
 * GitHub API ještě nemusí vracet). Když v seznamu už je, nemění se.
 */
export function withProject(projects: readonly Project[], project: Project | null): Project[] {
  if (!project || projects.some((p) => p.slug === project.slug)) return [...projects]
  return sortProjects([...projects, project])
}

async function loadProject(client: GitHubClient, slug: string): Promise<Project> {
  try {
    const file = await client.readFile(`${PROJECTS_DIR}/${slug}/PROJECT.md`)
    const { fields, heading } = parseItem(file.content)
    return {
      slug,
      key: fields.key ?? '',
      title: fields.title || heading || slug,
      status: toProjectStatus(fields.status),
      repo: fields.repo ?? '',
    }
  } catch (error) {
    // Složka bez PROJECT.md se ukáže, ať je vidět, že v hubu něco chybí.
    if (error instanceof GitHubError && error.kind === 'not-found') {
      return { slug, key: '', title: slug, status: 'unknown', repo: '' }
    }
    throw error
  }
}
