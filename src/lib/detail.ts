import { GitHubError, type GitHubClient } from './github'
import { parseItem, type ParsedItem } from './item'
import { PROJECTS_DIR } from './projects'

export type ItemKind = 'task' | 'bug' | 'story' | 'epic'

/** Pracovní položka (Task nebo Bug): list stromu bez dětí, projde celým workflow. */
export function isWorkItem(kind: ItemKind): boolean {
  return kind === 'task' || kind === 'bug'
}

export const ITEM_DIRS: Record<ItemKind, string> = {
  task: 'tasks',
  bug: 'bugs',
  story: 'stories',
  epic: 'epics',
}

export const KIND_LABEL: Record<ItemKind, string> = {
  task: 'Task',
  bug: 'Bug',
  story: 'Story',
  epic: 'Epic',
}

export interface LoadedItem {
  kind: ItemKind
  id: string
  path: string
  /** Celý text souboru; potřeba pro pozdější úpravy. */
  content: string
  sha: string
  parsed: ParsedItem
}

export class ItemNotFoundError extends Error {
  constructor(id: string) {
    super(`Položka ${id} v projektu neexistuje.`)
    this.name = 'ItemNotFoundError'
  }
}

/** Najde položku projektu podle ID v `tasks/`, `stories/` a `epics/`. */
export async function loadItem(
  client: GitHubClient,
  slug: string,
  id: string,
): Promise<LoadedItem> {
  for (const kind of ['task', 'bug', 'story', 'epic'] as const) {
    const path = `${PROJECTS_DIR}/${slug}/${ITEM_DIRS[kind]}/${id}.md`
    try {
      const file = await client.readFile(path)
      return {
        kind,
        id,
        path,
        content: file.content,
        sha: file.sha,
        parsed: parseItem(file.content),
      }
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'not-found') continue
      throw error
    }
  }
  throw new ItemNotFoundError(id)
}
