import {
  GitHubError,
  type DirEntry,
  type GitHubClient,
  type NewFile,
  type RepoInfo,
  type WriteFilesOptions,
} from '../lib/github'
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

/** `sha` souboru v testovacím hubu; mění se s obsahem jako u GitHubu. */
export function fakeSha(content: string): string {
  let hash = 0
  for (const char of content) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) | 0
  return `sha-${(hash >>> 0).toString(16)}`
}

export interface WriteCall {
  path: string
  content: string
  sha: string | null
  message: string
}

/** Datum posledního commitu podle cesty souboru (ISO), pro zaseklé Claimy. */
export type CommitDates = Record<string, string>

/**
 * Klient nad souborovým hubem v paměti. Zápis kontroluje `sha` jako GitHub:
 * nesedí-li, vyhodí konflikt. `writes` zaznamenává provedené zápisy, zápis
 * nastaví datum posledního commitu souboru na teď.
 */
export function fakeHubClient(
  files: HubFiles = DEFAULT_FILES,
  repo: RepoInfo = REPO,
  writes: WriteCall[] = [],
  commitDates: CommitDates = {},
) {
  const shaOf = (path: string) => fakeSha(files[path] ?? '')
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
      return { path, content, sha: shaOf(path) }
    },
    lastCommitDate: async (path: string) => {
      const date = commitDates[path]
      return date ? new Date(date) : null
    },
    writeFile: async (path: string, content: string, sha: string | null, message: string) => {
      const exists = files[path] !== undefined
      if ((exists && sha !== shaOf(path)) || (!exists && sha)) {
        throw new GitHubError('conflict', 409)
      }
      files[path] = content
      commitDates[path] = new Date().toISOString()
      writes.push({ path, content, sha, message })
      return { sha: shaOf(path), commitSha: `commit-${writes.length}` }
    },
    /** Víc souborů jedním commitem: ve `writes` mají všechny stejný `message` a `sha: null`. */
    writeFiles: async (newFiles: NewFile[], message: string, options: WriteFilesOptions = {}) => {
      for (const path of options.mustNotExist ?? []) {
        const taken = Object.keys(files).some((f) => f === path || f.startsWith(`${path}/`))
        if (taken) throw new GitHubError('conflict', 409, `${path} už existuje`)
      }
      for (const { path, content } of newFiles) {
        files[path] = content
        commitDates[path] = new Date().toISOString()
        writes.push({ path, content, sha: null, message })
      }
      return { commitSha: `commit-${writes.length}` }
    },
  } as unknown as GitHubClient
}

/** `createClient`, jehož `getRepo()` vrátí zadané repo nebo vyhodí zadanou chybu. */
export function fakeClients(
  result: RepoInfo | GitHubError | Error = REPO,
  files?: HubFiles,
  writes: WriteCall[] = [],
  commitDates: CommitDates = {},
) {
  const tokens: string[] = []
  const createClient: CreateClient = (session) => {
    tokens.push(session.token)
    const client = fakeHubClient(
      files,
      result instanceof Error ? REPO : result,
      writes,
      commitDates,
    )
    if (result instanceof Error) {
      ;(client as unknown as { getRepo: () => Promise<RepoInfo> }).getRepo = async () => {
        throw result
      }
    }
    return client
  }
  return { createClient, tokens }
}
