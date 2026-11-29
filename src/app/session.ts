/**
 * Uložení přihlášení v prohlížeči. Token nikam jinam neodchází; na síť ho posílá
 * jen `GitHubClient`, a to pouze na api.github.com.
 */

export interface Session {
  token: string
  owner: string
  repo: string
}

export const STORAGE_KEY = 'hub.session'
export const PROJECT_KEY = 'hub.project'
export const DEFAULT_HUB_REPO = 'SuperEddie17/task-manager'

type StorageName = 'localStorage' | 'sessionStorage'

function storage(name: StorageName): Storage | null {
  try {
    return globalThis[name] ?? null
  } catch {
    // Prohlížeč může přístup k úložišti zakázat (např. blokované cookies).
    return null
  }
}

function isSession(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return [v.token, v.owner, v.repo].every((x) => typeof x === 'string' && x !== '')
}

export function loadSession(): Session | null {
  for (const name of ['sessionStorage', 'localStorage'] as const) {
    try {
      const raw = storage(name)?.getItem(STORAGE_KEY)
      if (!raw) continue
      const parsed: unknown = JSON.parse(raw)
      if (isSession(parsed)) return parsed
    } catch {
      // Poškozený záznam se ignoruje.
    }
  }
  return null
}

/**
 * Uloží přihlášení. `remember: true` přežije zavření prohlížeče (localStorage),
 * jinak se smaže se zavřením karty (sessionStorage).
 */
export function saveSession(session: Session, remember: boolean): void {
  clearSession()
  try {
    storage(remember ? 'localStorage' : 'sessionStorage')?.setItem(
      STORAGE_KEY,
      JSON.stringify(session),
    )
  } catch {
    // Když úložiště nejde použít, přihlášení vydrží jen do obnovení stránky.
  }
}

export function clearSession(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      storage(name)?.removeItem(STORAGE_KEY)
      storage(name)?.removeItem(PROJECT_KEY)
    } catch {
      // Nic k smazání.
    }
  }
}

/** Naposledy vybraný projekt (slug), nebo `null`. */
export function loadSelectedProject(): string | null {
  try {
    return storage('localStorage')?.getItem(PROJECT_KEY) || null
  } catch {
    return null
  }
}

export function saveSelectedProject(slug: string | null): void {
  try {
    const store = storage('localStorage')
    if (slug) store?.setItem(PROJECT_KEY, slug)
    else store?.removeItem(PROJECT_KEY)
  } catch {
    // Výběr se pak jen nezapamatuje.
  }
}

/** Přijme `owner/repo` i URL repa na GitHubu. */
export function parseRepo(input: string): { owner: string; repo: string } | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
  const match = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(cleaned)
  if (!match) return null
  return { owner: match[1]!, repo: match[2]! }
}
