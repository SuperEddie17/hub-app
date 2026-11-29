import { GitHubError, type GitHubClient, type RepoInfo } from '../lib/github'
import type { CreateClient } from './auth'

export const REPO: RepoInfo = {
  fullName: 'SuperEddie17/task-manager',
  defaultBranch: 'main',
  private: true,
  canPush: true,
}

/** Klient, jehož `getRepo()` vrátí zadané repo nebo vyhodí zadanou chybu. */
export function fakeClients(result: RepoInfo | GitHubError | Error = REPO) {
  const tokens: string[] = []
  const createClient: CreateClient = (session) => {
    tokens.push(session.token)
    return {
      getRepo: async () => {
        if (result instanceof Error) throw result
        return result
      },
    } as unknown as GitHubClient
  }
  return { createClient, tokens }
}
