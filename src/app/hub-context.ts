import { createContext } from 'preact'
import { useContext } from 'preact/hooks'
import type { GitHubClient, RepoInfo } from '../lib/github'

export interface Hub {
  client: GitHubClient
  repo: RepoInfo
  logout: () => void
}

export const HubContext = createContext<Hub | null>(null)

/** Přihlášený klient pro obrazovky aplikace. Použitelné jen pod přihlášením. */
export function useHub(): Hub {
  const hub = useContext(HubContext)
  if (!hub) throw new Error('useHub() je použitelné jen po přihlášení')
  return hub
}
