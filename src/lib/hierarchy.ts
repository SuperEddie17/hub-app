/**
 * Hierarchie projektu Epic → Story → Task sestavená z polí `parent`.
 * Pravidla podle README hubu: Task patří pod Story, Epic, nebo pod nic,
 * Story pod Epic, nebo pod nic, Epic rodiče nemá.
 */
import { compareTasks, loadCards, toTaskCard, type TaskCard } from './board'
import { canHaveParent } from './create'
import { ITEM_DIRS, KIND_LABEL, type ItemKind } from './detail'
import type { GitHubClient } from './github'
import { parseItem } from './item'
import { PROJECTS_DIR } from './projects'

export interface HierarchyItem extends TaskCard {
  kind: ItemKind
  /** Hodnota pole `parent` z hlavičky, nebo `''`. */
  parent: string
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

const KINDS = ['epic', 'story', 'task'] as const satisfies readonly ItemKind[]
const KIND_ORDER: Record<ItemKind, number> = { epic: 0, story: 1, task: 2 }

export function toHierarchyItem(
  kind: ItemKind,
  content: string,
  path: string,
  fallbackId: string,
): HierarchyItem {
  const card = toTaskCard(content, path, fallbackId)
  return { ...card, kind, parent: parseItem(content).fields.parent ?? '' }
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
    if (node.item.kind === 'task') continue
    node.progress = countProgress(node.children.map((c) => c.item))
    node.taskProgress = countProgress(descendantTasks(node))
  }

  return { roots, byId }
}

/** Všechny Tasky pod uzlem, včetně Tasků pod jeho Story. */
export function descendantTasks(node: TreeNode): HierarchyItem[] {
  return node.children.flatMap((child) =>
    child.item.kind === 'task' ? [child.item] : descendantTasks(child),
  )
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
