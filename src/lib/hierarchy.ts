/**
 * Hierarchie projektu Epic → Story → Task sestavená z polí `parent`.
 * Pravidla podle README hubu: Task patří pod Story, Epic, nebo pod nic,
 * Story pod Epic, nebo pod nic, Epic rodiče nemá.
 */
import { compareTasks, loadCards, toTaskCard, type TaskCard } from './board'
import { canHaveParent } from './create'
import { isWorkItem, ITEM_DIRS, KIND_LABEL, type ItemKind } from './detail'
import type { GitHubClient } from './github'
import { parseItem, parseList } from './item'
import { PROJECTS_DIR } from './projects'

export interface HierarchyItem extends TaskCard {
  kind: ItemKind
  /** Hodnota pole `parent` z hlavičky, nebo `''`. */
  parent: string
  /** Ruční barva Epicu z pole `color` (název z palety), jinak chybí. */
  color?: string
  /** Odkaz na PR z hlavičky; rozhoduje, jestli jde z `review` rovnou do `done`. */
  pr?: string
  /** Labels z hlavičky. */
  labels?: string[]
}

export interface ParentIssue {
  /** ID rodiče tak, jak je v hlavičce. */
  parent: string
  reason: 'not-found' | 'wrong-kind'
  message: string
}

export interface Progress {
  done: number
  /** Všechny děti kromě `cancelled`. */
  total: number
}

export interface TreeNode {
  item: HierarchyItem
  /** Story před Tasky, uvnitř podle priority a data založení. */
  children: TreeNode[]
  /** Neplatný `parent`; uzel je pak na nejvyšší úrovni. */
  parentIssue: ParentIssue | null
  /** Postup přímých dětí. U Tasku `null`. */
  progress: Progress | null
  /** Postup všech Tasků pod uzlem (u Epicu i Tasků pod jeho Story). U Tasku `null`. */
  taskProgress: Progress | null
}

export interface Hierarchy {
  /** Položky bez rodiče a položky s neplatným rodičem: Epicy → Story → Tasky. */
  roots: TreeNode[]
  byId: Map<string, TreeNode>
}

const KINDS = ['epic', 'story', 'task', 'bug'] as const satisfies readonly ItemKind[]
const KIND_ORDER: Record<ItemKind, number> = { epic: 0, story: 1, task: 2, bug: 3 }

export function toHierarchyItem(
  kind: ItemKind,
  content: string,
  path: string,
  fallbackId: string,
): HierarchyItem {
  const card = toTaskCard(content, path, fallbackId)
  const { fields } = parseItem(content)
  const item: HierarchyItem = {
    ...card,
    kind,
    parent: fields.parent ?? '',
    labels: parseList(fields.labels ?? ''),
  }
  if (fields.color) item.color = fields.color
  if (fields.pr) item.pr = fields.pr
  return item
}

/** Načte Epicy, Story a Tasky projektu. Složky i soubory se čtou paralelně. */
export async function loadHierarchyItems(
  client: GitHubClient,
  slug: string,
): Promise<HierarchyItem[]> {
  const perKind = await Promise.all(
    KINDS.map((kind) =>
      loadCards(client, `${PROJECTS_DIR}/${slug}/${ITEM_DIRS[kind]}`, (content, path, id) =>
        toHierarchyItem(kind, content, path, id),
      ),
    ),
  )
  return perKind.flat()
}

export async function loadHierarchy(client: GitHubClient, slug: string): Promise<Hierarchy> {
  return buildHierarchy(await loadHierarchyItems(client, slug))
}

function compareNodes(a: TreeNode, b: TreeNode): number {
  return KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] || compareTasks(a.item, b.item)
}

function checkParent(item: HierarchyItem, parent: TreeNode | undefined): ParentIssue | null {
  const id = item.parent
  if (!parent) {
    return { parent: id, reason: 'not-found', message: `Rodič ${id} v projektu neexistuje.` }
  }
  if (!canHaveParent(item.kind, parent.item.kind)) {
    const kind = KIND_LABEL[item.kind]
    const message =
      item.kind === 'epic'
        ? `Epic nemá mít rodiče (${id}).`
        : `${kind} nesmí být pod ${KIND_LABEL[parent.item.kind]} (${id}).`
    return { parent: id, reason: 'wrong-kind', message }
  }
  return null
}

function countProgress(items: HierarchyItem[]): Progress {
  const counted = items.filter((i) => i.status !== 'cancelled')
  return { done: counted.filter((i) => i.status === 'done').length, total: counted.length }
}

/**
 * Sestaví strom z položek projektu. Žádná položka se neztratí: neplatný rodič
 * (neexistující ID, špatný typ) dá položku na nejvyšší úroveň s `parentIssue`.
 * Při duplicitním ID platí v `byId` první položka v pořadí Epic → Story → Task.
 */
export function buildHierarchy(items: HierarchyItem[]): Hierarchy {
  const nodes: TreeNode[] = items.map((item) => ({
    item,
    children: [],
    parentIssue: null,
    progress: null,
    taskProgress: null,
  }))
  nodes.sort(compareNodes)

  const byId = new Map<string, TreeNode>()
  for (const node of nodes) if (!byId.has(node.item.id)) byId.set(node.item.id, node)

  const roots: TreeNode[] = []
  for (const node of nodes) {
    if (!node.item.parent) {
      roots.push(node)
      continue
    }
    const parent = byId.get(node.item.parent)
    node.parentIssue = checkParent(node.item, parent)
    if (node.parentIssue || !parent) roots.push(node)
    else parent.children.push(node)
  }

  // Validní vazby vedou jen Epic → Story → Task, takže strom nemá cykly.
  for (const node of nodes) {
    if (isWorkItem(node.item.kind)) continue
    node.progress = countProgress(node.children.map((c) => c.item))
    node.taskProgress = countProgress(descendantTasks(node))
  }

  return { roots, byId }
}

/** Všechny Tasky pod uzlem, včetně Tasků pod jeho Story. */
export function descendantTasks(node: TreeNode): HierarchyItem[] {
  return node.children.flatMap((child) =>
    isWorkItem(child.item.kind) ? [child.item] : descendantTasks(child),
  )
}

/** Všechny položky pod uzlem (Story i Tasky), bez uzlu samotného. */
export function descendantItems(node: TreeNode): HierarchyItem[] {
  return node.children.flatMap((child) => [child.item, ...descendantItems(child)])
}

/**
 * Epic, pod který položka patří: přímý rodič, nebo Epic její Story.
 * Epic vrátí sám sebe. Bez platného Epicu `null`.
 */
export function epicOf(hierarchy: Hierarchy, id: string): HierarchyItem | null {
  let node = hierarchy.byId.get(id)
  while (node) {
    if (node.item.kind === 'epic') return node.item
    if (node.parentIssue || !node.item.parent) return null
    node = hierarchy.byId.get(node.item.parent)
  }
  return null
}

export interface FilterOption {
  id: string
  title: string
  kind: 'epic' | 'story'
  /** Story pod Epicem má 1, jinak 0. */
  depth: 0 | 1
}

/**
 * Epicy a Story pro filtr nástěnky: každý Epic a hned pod ním jeho Story,
 * na konci Story bez Epicu (i s neplatným rodičem).
 */
export function parentOptions(hierarchy: Hierarchy): FilterOption[] {
  const option = (node: TreeNode, depth: 0 | 1): FilterOption => ({
    id: node.item.id,
    title: node.item.title,
    kind: node.item.kind as 'epic' | 'story',
    depth,
  })
  const epics = hierarchy.roots.filter((n) => n.item.kind === 'epic')
  const loose = hierarchy.roots.filter((n) => n.item.kind === 'story')
  return [
    ...epics.flatMap((epic) => [
      option(epic, 0),
      ...epic.children.filter((c) => c.item.kind === 'story').map((s) => option(s, 1)),
    ]),
    ...loose.map((story) => option(story, 0)),
  ]
}

export interface StoryGroup<T extends HierarchyItem> {
  story: HierarchyItem
  tasks: T[]
}

/**
 * Rozdělí položky sloupce nástěnky na skupiny podle Story. Do skupiny patří jen
 * Task s platnou Story jako rodičem; skupiny jsou v pořadí prvního výskytu a
 * Tasky v nich drží pořadí vstupu. Vše ostatní (Task bez Story nebo s neplatným
 * rodičem, Epic, Story) zůstane v `rest`, také v pořadí vstupu.
 */
export function groupByStory<T extends HierarchyItem>(
  items: T[],
  hierarchy: Hierarchy,
): { groups: StoryGroup<T>[]; rest: T[] } {
  const groups = new Map<string, StoryGroup<T>>()
  const rest: T[] = []
  for (const item of items) {
    const node = hierarchy.byId.get(item.id)
    const parent = item.parent ? hierarchy.byId.get(item.parent) : undefined
    if (!isWorkItem(item.kind) || node?.parentIssue || parent?.item.kind !== 'story') {
      rest.push(item)
      continue
    }
    const group = groups.get(parent.item.id) ?? { story: parent.item, tasks: [] }
    group.tasks.push(item)
    groups.set(parent.item.id, group)
  }
  return { groups: [...groups.values()], rest }
}

/** Hodnota filtru nástěnky pro položky bez rodiče (nepoužitelná jako ID, to má prefix klíče). */
export const NO_PARENT = 'none'

/**
 * Položky bez rodiče: na nejvyšší úrovni stromu, tedy i s neplatným rodičem, který
 * se na kartě ukáže jako chyba.
 */
export function itemsWithoutParent(hierarchy: Hierarchy): HierarchyItem[] {
  return hierarchy.roots.map((node) => node.item)
}

/**
 * Tasky pod Epicem (včetně Tasků jeho Story) nebo pod Story.
 * Pro neznámé ID nebo Task `null`.
 */
export function tasksUnder(hierarchy: Hierarchy, id: string): HierarchyItem[] | null {
  const node = hierarchy.byId.get(id)
  if (!node || isWorkItem(node.item.kind)) return null
  return descendantTasks(node)
}

/** Hotová nebo zrušená položka. */
export function isClosed(item: HierarchyItem): boolean {
  return item.status === 'done' || item.status === 'cancelled'
}

/**
 * Strom pro zobrazení. S `hideClosed` vynechá hotové a zrušené uzly, ale ne ty,
 * pod kterými je ještě něco otevřeného, aby otevřené položky nezmizely.
 * Postup uzlů zůstává spočítaný ze všech dětí. Původní strom se nemění.
 */
export function filterTree(nodes: TreeNode[], options: { hideClosed: boolean }): TreeNode[] {
  if (!options.hideClosed) return nodes
  return nodes.flatMap((node) => {
    const children = filterTree(node.children, options)
    if (isClosed(node.item) && children.length === 0) return []
    return [{ ...node, children }]
  })
}

/**
 * Podstrom Epicu nebo Story pro sekci Strom v detailu: přímé děti uzlu (Story
 * s jejich Tasky/Bugy, Tasky/Bugy přímo pod Epicem), každý uzel s postupem svých
 * přímých dětí bez zrušených. Se `hideCancelled` vynechá zrušené uzly i s jejich
 * podstromem; postup se tím nemění. Pro neznámé ID nebo Task/Bug vrátí `[]`.
 * Původní strom se nemění.
 */
export function subtree(
  hierarchy: Hierarchy,
  id: string,
  options: { hideCancelled: boolean },
): TreeNode[] {
  const node = hierarchy.byId.get(id)
  if (!node || isWorkItem(node.item.kind)) return []
  return dropCancelled(node.children, options.hideCancelled)
}

function dropCancelled(nodes: TreeNode[], hide: boolean): TreeNode[] {
  if (!hide) return nodes
  return nodes
    .filter((n) => n.item.status !== 'cancelled')
    .map((n) => ({ ...n, children: dropCancelled(n.children, hide) }))
}
