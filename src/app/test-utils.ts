import { GitHubError, type DirEntry, type GitHubClient, type RepoInfo } from '../lib/github'
import type { CreateClient } from './auth'

export const REPO: RepoInfo = {
  fullName: 'SuperEddie17/task-manager',
  defaultBranch: 'main',
  private: true,
  canPush: true,
}

/** Obsah hubu pro testy: cesta souboru → text. */
export type HubFiles = Record<string, string>

export const PROJECT_HUB = `---
key: hub
title: Hub App
status: active
repo: supereddie17/hub-app
---
# Hub App
`

export const PROJECT_ME = `---
key: me
title: Osobní
status: active
---
# Osobní
`

export const PROJECT_OLD = `---
key: old
title: Stará aplikace
status: archived
---
# Stará aplikace
`

export const DEFAULT_FILES: HubFiles = {
  'projects/hub-app/PROJECT.md': PROJECT_HUB,
  'projects/me/PROJECT.md': PROJECT_ME,
  'projects/old/PROJECT.md': PROJECT_OLD,
}

/** Klient nad souborovým hubem v paměti. */
export function fakeHubClient(files: HubFiles = DEFAULT_FILES, repo: RepoInfo = REPO) {
  return {
    getRepo: async () => repo,
    listDir: async (path: string): Promise<DirEntry[]> => {
      const prefix = `${path.replace(/\/$/, '')}/`
      const seen = new Map<string, DirEntry>()
      for (const file of Object.keys(files)) {
        if (!file.startsWith(prefix)) continue
        const [name, ...rest] = file.slice(prefix.length).split('/')
        const type = rest.length ? 'dir' : 'file'
        seen.set(name!, { name: name!, path: prefix + name, type, sha: `sha-${name}` })
      }
      if (!seen.size) throw new GitHubError('not-found', 404)
      return [...seen.values()]
    },
    readFile: async (path: string) => {
      const content = files[path]
      if (content === undefined) throw new GitHubError('not-found', 404)
      return { path, content, sha: `sha-${path}` }
    },
  } as unknown as GitHubClient
}

/** `createClient`, jehož `getRepo()` vrátí zadané repo nebo vyhodí zadanou chybu. */
export function fakeClients(result: RepoInfo | GitHubError | Error = REPO, files?: HubFiles) {
  const tokens: string[] = []
  const createClient: CreateClient = (session) => {
    tokens.push(session.token)
    const client = fakeHubClient(files, result instanceof Error ? REPO : result)
    if (result instanceof Error) {
      ;(client as unknown as { getRepo: () => Promise<RepoInfo> }).getRepo = async () => {
        throw result
      }
    }
    return client
  }
  return { createClient, tokens }
}
