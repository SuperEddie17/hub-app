/**
 * Založení nového projektu ze šablon `templates/PROJECT.md` a `templates/ROADMAP.md` hubu.
 * Oba soubory vzniknou jedním commitem `<slug>: založení projektu`.
 */
import { GitHubError, isConflict, type GitHubClient } from './github'
import { ItemFormatError, parseItem, setField, setHeading, stripFieldComments } from './item'
import { loadProjects, PROJECTS_DIR, type Project } from './projects'
import { TEMPLATES_DIR } from './create'

export const PROJECT_TEMPLATE = `${TEMPLATES_DIR}/PROJECT.md`
export const ROADMAP_TEMPLATE = `${TEMPLATES_DIR}/ROADMAP.md`
export const KEY_MIN = 2
export const KEY_MAX = 10
export const TITLE_MAX = 80
/** Kolikrát se zápis zkusí znovu, když se větev hubu mezitím pohnula. */
export const MAX_PROJECT_ATTEMPTS = 3

const KEY_PATTERN = /^[a-z][a-z0-9]*$/
const REPO_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/

export interface NewProjectInput {
  title: string
  key: string
  /** Výchozí repo s kódem `owner/repo`, nepovinné. */
  repo?: string
}

export type ProjectField = 'title' | 'key' | 'repo'
export type ProjectErrors = Partial<Record<ProjectField, string>>

export interface ValidatedProject {
  title: string
  key: string
  repo: string
  slug: string
}

/** Chybný vstup formuláře; `errors` jsou vysvětlení u jednotlivých polí. */
export class ProjectInputError extends Error {
  readonly errors: ProjectErrors

  constructor(errors: ProjectErrors) {
    super(Object.values(errors).join(' '))
    this.name = 'ProjectInputError'
    this.errors = errors
  }
}

function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim()
}

/** Název složky z názvu projektu: malá písmena bez diakritiky, ostatní znaky → `-`. */
export function projectSlug(title: string): string {
  return title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

/**
 * Ověří vstup proti projektům hubu. Vrátí upravené hodnoty a slug, nebo chyby
 * po polích. Nic nezapisuje, takže jde volat i při psaní ve formuláři.
 */
export function validateNewProject(
  input: NewProjectInput,
  projects: readonly Project[],
): { ok: true; value: ValidatedProject } | { ok: false; errors: ProjectErrors } {
  const errors: ProjectErrors = {}
  const title = cleanTitle(input.title)
  const key = input.key.trim()
  const repo = (input.repo ?? '').trim()
  const slug = projectSlug(title)

  if (!title) errors.title = 'Napiš název projektu.'
  else if (title.length > TITLE_MAX) errors.title = `Název může mít nejvýš ${TITLE_MAX} znaků.`
  else if (!slug) errors.title = 'Název musí obsahovat aspoň jedno písmeno nebo číslici.'
  else {
    const clash = projects.find((p) => p.slug === slug)
    if (clash) {
      errors.title = `Složka ${PROJECTS_DIR}/${slug}/ už v hubu je (projekt „${clash.title}“). Zvol jiný název.`
    }
  }

  if (!key) errors.key = 'Napiš klíč projektu.'
  else if (key.length < KEY_MIN || key.length > KEY_MAX || !KEY_PATTERN.test(key)) {
    errors.key = `Klíč musí mít ${KEY_MIN}–${KEY_MAX} znaků, jen malá písmena bez diakritiky a číslice, a začínat písmenem.`
  } else {
    const clash = projects.find((p) => p.key === key)
    if (clash) errors.key = `Klíč ${key} už má projekt „${clash.title}“.`
  }

  if (repo && !REPO_PATTERN.test(repo)) {
    errors.repo = 'Repo zadej ve tvaru owner/repo, např. supereddie17/web.'
  }

  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { title, key, repo, slug } }
}

/** Vyplní šablonu PROJECT.md: hlavička bez komentářů, `key`, `title`, `status: active`, `repo`, nadpis. */
export function fillProjectTemplate(template: string, value: ValidatedProject): string {
  const { fields } = parseItem(template)
  if (!('key' in fields)) {
    throw new ItemFormatError(`Šablona ${PROJECT_TEMPLATE} nemá hlavičku s polem key.`)
  }
  let text = stripFieldComments(template)
  text = setField(text, 'key', value.key)
  text = setField(text, 'title', value.title)
  text = setField(text, 'status', 'active')
  text = setField(text, 'repo', value.repo)
  return setHeading(text, value.title)
}

/** Vyplní šablonu ROADMAP.md: nadpis `# Roadmap: <název>`, zbytek beze změny. */
export function fillRoadmapTemplate(template: string, title: string): string {
  return setHeading(template, `Roadmap: ${title}`)
}

export function commitMessage(slug: string): string {
  return `${slug}: založení projektu`
}

async function readTemplate(client: GitHubClient, path: string): Promise<string> {
  try {
    return (await client.readFile(path)).content
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'not-found') {
      throw new Error(`V hubu chybí šablona ${path}.`)
    }
    throw error
  }
}

/** Projekty hubu; prázdný hub (bez složky `projects/`) je prázdný seznam. */
async function loadProjectsOrNone(client: GitHubClient): Promise<Project[]> {
  try {
    return await loadProjects(client)
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'not-found') return []
    throw error
  }
}

/**
 * Založí projekt: načte aktuální projekty a šablony z hubu, ověří vstup a zapíše
 * `projects/<slug>/PROJECT.md` a `ROADMAP.md` jedním commitem. Chybný vstup vyhodí
 * `ProjectInputError`. Když se větev hubu mezitím pohnula, zkusí to znovu
 * s novým ověřením (nejvýš `MAX_PROJECT_ATTEMPTS`×).
 */
export async function createProject(
  client: GitHubClient,
  input: NewProjectInput,
): Promise<Project> {
  const [projectTemplate, roadmapTemplate] = await Promise.all([
    readTemplate(client, PROJECT_TEMPLATE),
    readTemplate(client, ROADMAP_TEMPLATE),
  ])

  for (let attempt = 0; attempt < MAX_PROJECT_ATTEMPTS; attempt++) {
    const projects = await loadProjectsOrNone(client)
    const result = validateNewProject(input, projects)
    if (!result.ok) throw new ProjectInputError(result.errors)
    const value = result.value
    const dir = `${PROJECTS_DIR}/${value.slug}`
    try {
      await client.writeFiles(
        [
          { path: `${dir}/PROJECT.md`, content: fillProjectTemplate(projectTemplate, value) },
          { path: `${dir}/ROADMAP.md`, content: fillRoadmapTemplate(roadmapTemplate, value.title) },
        ],
        commitMessage(value.slug),
        { mustNotExist: [dir] },
      )
      return {
        slug: value.slug,
        key: value.key,
        title: value.title,
        status: 'active',
        repo: value.repo,
      }
    } catch (error) {
      // Konflikt: někdo mezitím zapsal do hubu. Další kolo načte projekty znovu,
      // takže obsazený slug nebo klíč skončí srozumitelnou chybou u pole.
      if (!isConflict(error)) throw error
    }
  }
  throw new Error('Hub se během zakládání opakovaně změnil. Zkus to znovu.')
}
