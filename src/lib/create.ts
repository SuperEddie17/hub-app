/**
 * Založení nové položky (Task, Story, Epic) ze šablony v `templates/` hubu.
 * Šablona se čte přes API, takže změna šablony v hubu se projeví bez nasazení aplikace.
 */
import type { Priority } from './board'
import { ITEM_DIRS, KIND_LABEL, type ItemKind } from './detail'
import { GitHubError, isConflict, type GitHubClient } from './github'
import { newItemId } from './ids'
import {
  appendLog,
  ItemFormatError,
  parseItem,
  setField,
  setHeading,
  stripFieldComments,
} from './item'
import { PROJECTS_DIR, type Project } from './projects'

export const TEMPLATES_DIR = 'templates'
/** Kolikrát se zkusí nové ID, když soubor se stejným ID mezitím vznikl. */
export const MAX_CREATE_ATTEMPTS = 5

const KINDS = ['task', 'bug', 'story', 'epic'] as const satisfies readonly ItemKind[]

/** Pravidla rodiče z README hubu: Task pod Story nebo Epic, Story pod Epic, Epic bez rodiče. */
const PARENT_KINDS: Record<ItemKind, readonly ItemKind[]> = {
  task: ['story', 'epic'],
  bug: ['story', 'epic'],
  story: ['epic'],
  epic: [],
}

export function allowedParentKinds(kind: ItemKind): readonly ItemKind[] {
  return PARENT_KINDS[kind]
}

export function canHaveParent(child: ItemKind, parent: ItemKind): boolean {
  return PARENT_KINDS[child].includes(parent)
}

export interface ParentRef {
  id: string
  kind: ItemKind
}

export interface ParentOption extends ParentRef {
  title: string
  status: string
}

export interface NewItemInput {
  kind: ItemKind
  title: string
  priority?: Priority
  parent?: ParentRef | null
}

export interface TemplateValues {
  id: string
  title: string
  /** Datum založení `YYYY-MM-DD`. */
  created: string
  priority?: Priority
  parent?: string
}

export function templatePath(kind: ItemKind): string {
  return `${TEMPLATES_DIR}/${kind}.md`
}

export function itemPath(slug: string, kind: ItemKind, id: string): string {
  return `${PROJECTS_DIR}/${slug}/${ITEM_DIRS[kind]}/${id}.md`
}

function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim()
}

/**
 * Vyplní šablonu: hlavička bez komentářů, `id`, `title`, `status: refinement`,
 * `created`, volitelně `priority` a `parent`, nadpis `#` a první záznam v Logu.
 * Zbytek šablony zůstane beze změny.
 */
export function fillTemplate(template: string, values: TemplateValues, kind: ItemKind): string {
  const parsed = parseItem(template)
  if (!('id' in parsed.fields)) {
    throw new ItemFormatError(`Šablona ${templatePath(kind)} nemá hlavičku s polem id.`)
  }
  if (!parsed.sections.some((s) => s.title === 'Log')) {
    throw new ItemFormatError(`Šablona ${templatePath(kind)} nemá sekci ## Log.`)
  }
  const title = cleanTitle(values.title)
  if (!title) throw new Error('Napiš název položky.')

  let text = stripFieldComments(template)
  text = setField(text, 'id', values.id)
  text = setField(text, 'title', title)
  text = setField(text, 'status', 'refinement')
  text = setField(text, 'created', values.created)
  if (values.priority) text = setField(text, 'priority', values.priority)
  if (values.parent) text = setField(text, 'parent', values.parent)
  text = setHeading(text, title)
  return appendLog(text, `${values.created} me: Založeno.`)
}

const templateCache = new WeakMap<GitHubClient, Map<ItemKind, Promise<string>>>()

/**
 * Přečte šablonu typu. Bug má stejnou stavbu jako Task, takže když hub
 * `templates/bug.md` nemá, použije se šablona Tasku.
 */
async function readTemplate(client: GitHubClient, kind: ItemKind): Promise<string> {
  const missing = (error: unknown) => error instanceof GitHubError && error.kind === 'not-found'
  try {
    return (await client.readFile(templatePath(kind))).content
  } catch (error) {
    if (!missing(error)) throw error
    if (kind === 'bug') return readTemplate(client, 'task')
    throw new Error(`V hubu chybí šablona ${templatePath(kind)}.`)
  }
}

/** Načte šablonu z hubu. V rámci přihlášení (klienta) se drží v paměti. */
export function loadTemplate(client: GitHubClient, kind: ItemKind): Promise<string> {
  let cache = templateCache.get(client)
  if (!cache) templateCache.set(client, (cache = new Map()))
  let pending = cache.get(kind)
  if (!pending) {
    pending = readTemplate(client, kind).then(
      (content) => content,
      (error: unknown) => {
        cache.delete(kind)
        throw error
      },
    )
    cache.set(kind, pending)
  }
  return pending
}

async function listIds(client: GitHubClient, slug: string, kind: ItemKind): Promise<string[]> {
  try {
    const entries = await client.listDir(`${PROJECTS_DIR}/${slug}/${ITEM_DIRS[kind]}`)
    return entries
      .filter((e) => e.type === 'file' && e.name.endsWith('.md'))
      .map((e) => e.name.replace(/\.md$/, ''))
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'not-found') return []
    throw error
  }
}

/** ID všech položek projektu (podle názvů souborů). Složky se načítají paralelně. */
export async function loadTakenIds(client: GitHubClient, slug: string): Promise<Set<string>> {
  const lists = await Promise.all(KINDS.map((kind) => listIds(client, slug, kind)))
  return new Set(lists.flat())
}

const KIND_ORDER: Record<ItemKind, number> = { epic: 0, story: 1, task: 2, bug: 3 }

/**
 * Možní rodiče pro položku typu `kind`: Story a Epicy projektu podle pravidel README,
 * bez hotových a zrušených. Seřazené Epicy → Story, pak podle názvu.
 */
export async function loadParentOptions(
  client: GitHubClient,
  slug: string,
  kind: ItemKind,
): Promise<ParentOption[]> {
  const kinds = allowedParentKinds(kind)
  const perKind = await Promise.all(
    kinds.map(async (parentKind) => {
      const ids = await listIds(client, slug, parentKind)
      return Promise.all(
        ids.map(async (id): Promise<ParentOption> => {
          const { content } = await client.readFile(itemPath(slug, parentKind, id))
          const { fields, heading } = parseItem(content)
          return {
            id: fields.id || id,
            kind: parentKind,
            title: fields.title || heading || id,
            status: fields.status ?? '',
          }
        }),
      )
    }),
  )
  return perKind
    .flat()
    .filter((o) => o.status !== 'done' && o.status !== 'cancelled')
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        a.title.localeCompare(b.title, 'cs') ||
        a.id.localeCompare(b.id),
    )
}

export interface CreatedItem {
  id: string
  path: string
  content: string
  sha: string
}

export interface CreateOptions {
  /** Datum založení `YYYY-MM-DD`. */
  date: string
  /** Pro testy: generátor ID; výchozí je `newItemId`. */
  generateId?: (key: string, taken: ReadonlySet<string>) => string
}

/**
 * Založí položku jedním commitem `<id>: založeno`. Zápis jde se `sha: null`, takže
 * existující soubor nepřepíše. Když soubor s vygenerovaným ID mezitím vznikl,
 * zkusí nové ID (nejvýš `MAX_CREATE_ATTEMPTS`×).
 */
export async function createItem(
  client: GitHubClient,
  project: Project,
  input: NewItemInput,
  options: CreateOptions,
): Promise<CreatedItem> {
  const title = cleanTitle(input.title)
  if (!title) throw new Error('Napiš název položky.')
  if (!project.key) {
    throw new Error('Projekt nemá v PROJECT.md vyplněný key, ID nejde vytvořit.')
  }
  const parent = input.parent ?? null
  if (parent && !canHaveParent(input.kind, parent.kind)) {
    throw new Error(
      `${KIND_LABEL[input.kind]} nemůže patřit pod ${KIND_LABEL[parent.kind]} (pravidla README hubu).`,
    )
  }
  const generateId = options.generateId ?? newItemId

  const [template, taken] = await Promise.all([
    loadTemplate(client, input.kind),
    loadTakenIds(client, project.slug),
  ])

  for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
    const id = generateId(project.key, taken)
    const content = fillTemplate(
      template,
      { id, title, created: options.date, priority: input.priority, parent: parent?.id },
      input.kind,
    )
    const path = itemPath(project.slug, input.kind, id)
    try {
      const result = await client.writeFile(path, content, null, `${id}: založeno`)
      return { id, path, content, sha: result.sha }
    } catch (error) {
      if (!isConflict(error)) throw error
      taken.add(id)
    }
  }
  throw new Error(
    `Položku se nepodařilo založit, ${MAX_CREATE_ATTEMPTS}× po sobě vzniklo obsazené ID. Zkus to znovu.`,
  )
}
