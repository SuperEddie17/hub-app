/**
 * Klient pro GitHub REST API, přes který aplikace čte a zapisuje soubory hubu.
 * Ostatní moduly na API nesahají přímo, jdou vždy přes tento klient.
 */

export const API_ORIGIN = 'https://api.github.com'
const API_VERSION = '2022-11-28'

export interface RepoRef {
  owner: string
  repo: string
  /** Větev hubu, do které se čte a zapisuje. Výchozí `main`. */
  branch?: string
}

export interface RepoInfo {
  fullName: string
  defaultBranch: string
  private: boolean
  /** Má token právo zapisovat obsah (Contents: Read and write)? */
  canPush: boolean
}

export interface DirEntry {
  name: string
  path: string
  type: 'file' | 'dir' | 'other'
  sha: string
}

export interface FileContent {
  path: string
  content: string
  sha: string
}

export interface WriteResult {
  /** Nové `sha` souboru; potřeba pro další zápis. */
  sha: string
  commitSha: string
}

export interface NewFile {
  path: string
  content: string
}

export interface WriteFilesOptions {
  /**
   * Cesty (soubory i složky), které v základním commitu nesmí existovat.
   * Když existují, zápis skončí konfliktem a nic se nezapíše.
   */
  mustNotExist?: string[]
}

export type GitHubErrorKind =
  'unauthorized' | 'forbidden' | 'rate-limited' | 'not-found' | 'conflict' | 'network' | 'unknown'

const MESSAGES: Record<GitHubErrorKind, string> = {
  unauthorized: 'Token je neplatný nebo vypršel.',
  forbidden: 'Token nemá k této akci oprávnění.',
  'rate-limited': 'Byl vyčerpán limit požadavků na GitHub API. Zkus to za chvíli.',
  'not-found': 'Repo nebo soubor nebyl nalezen, případně k němu token nemá přístup.',
  conflict: 'Soubor mezitím změnil někdo jiný. Načti ho znovu.',
  network: 'Nepodařilo se spojit s GitHubem. Zkontroluj připojení.',
  unknown: 'GitHub vrátil neočekávanou chybu.',
}

export class GitHubError extends Error {
  readonly kind: GitHubErrorKind
  readonly status: number | null
  /** Zpráva z odpovědi GitHubu (pro ladění, ne pro UI). */
  readonly detail: string | undefined

  constructor(kind: GitHubErrorKind, status: number | null = null, detail?: string) {
    super(MESSAGES[kind])
    this.name = 'GitHubError'
    this.kind = kind
    this.status = status
    this.detail = detail
  }
}

export function isConflict(error: unknown): boolean {
  return error instanceof GitHubError && error.kind === 'conflict'
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

export interface GitHubClientOptions {
  /** Pro testy; výchozí je globální `fetch`. */
  fetch?: FetchFn
}

export class GitHubClient {
  readonly #token: string
  readonly #fetch: FetchFn
  readonly owner: string
  readonly repo: string
  readonly branch: string

  constructor(token: string, ref: RepoRef, options: GitHubClientOptions = {}) {
    if (!token.trim()) throw new Error('Token nesmí být prázdný.')
    this.#token = token.trim()
    this.owner = ref.owner
    this.repo = ref.repo
    this.branch = ref.branch ?? 'main'
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  }

  async getRepo(): Promise<RepoInfo> {
    const data = await this.#request<RepoResponse>('GET', this.#repoPath())
    return {
      fullName: data.full_name,
      defaultBranch: data.default_branch,
      private: data.private,
      canPush: data.permissions?.push === true,
    }
  }

  async listDir(path: string): Promise<DirEntry[]> {
    const data = await this.#request<ContentResponse | ContentResponse[]>(
      'GET',
      this.#contentsPath(path),
      { ref: this.branch },
    )
    if (!Array.isArray(data)) throw new GitHubError('unknown', 200, `${path} není složka`)
    return data.map((item) => ({
      name: item.name,
      path: item.path,
      type: item.type === 'file' || item.type === 'dir' ? item.type : 'other',
      sha: item.sha,
    }))
  }

  async readFile(path: string): Promise<FileContent> {
    const data = await this.#request<ContentResponse | ContentResponse[]>(
      'GET',
      this.#contentsPath(path),
      { ref: this.branch },
    )
    if (Array.isArray(data) || data.type !== 'file') {
      throw new GitHubError('unknown', 200, `${path} není soubor`)
    }
    let encoded = data.content
    // Contents API vrací obsah jen do 1 MB, větší soubory se dočtou přes Git Blobs API.
    if (data.encoding !== 'base64' || encoded === undefined) {
      const blob = await this.#request<BlobResponse>(
        'GET',
        `${this.#repoPath()}/git/blobs/${data.sha}`,
      )
      encoded = blob.content
    }
    return { path: data.path, content: decodeBase64Utf8(encoded), sha: data.sha }
  }

  /**
   * Datum posledního commitu ve větvi hubu, který změnil soubor `path`
   * (datum committeru, tedy kdy změna do větve přišla). `null`, když žádný není.
   */
  async lastCommitDate(path: string): Promise<Date | null> {
    const data = await this.#request<CommitResponse[]>('GET', `${this.#repoPath()}/commits`, {
      sha: this.branch,
      path,
      per_page: '1',
    })
    const date = data[0]?.commit.committer?.date ?? data[0]?.commit.author?.date
    return date ? new Date(date) : null
  }

  /**
   * Zapíše soubor jako jeden commit do větve hubu.
   * `sha` je verze, ze které změna vychází (`null` pro nový soubor). Když se
   * soubor mezitím změnil, vyhodí `GitHubError` s `kind: 'conflict'`.
   */
  async writeFile(
    path: string,
    content: string,
    sha: string | null,
    message: string,
  ): Promise<WriteResult> {
    const body: Record<string, string> = {
      message,
      content: encodeBase64Utf8(content),
      branch: this.branch,
    }
    if (sha) body.sha = sha
    const data = await this.#request<WriteResponse>(
      'PUT',
      this.#contentsPath(path),
      undefined,
      body,
    )
    return { sha: data.content.sha, commitSha: data.commit.sha }
  }

  /**
   * Zapíše víc souborů jedním commitem do větve hubu (Git Data API). Větev se
   * posune bez `force`: když se mezitím pohnula, vyhodí `GitHubError` s
   * `kind: 'conflict'` a nic se nezapíše. Stejně skončí, když některá cesta
   * z `mustNotExist` v základním commitu už existuje.
   */
  async writeFiles(
    files: NewFile[],
    message: string,
    options: WriteFilesOptions = {},
  ): Promise<{ commitSha: string }> {
    if (files.length === 0) throw new Error('Není co zapsat.')
    const refPath = `${this.#repoPath()}/git/refs/heads/${encodeURIComponent(this.branch)}`
    const ref = await this.#request<RefResponse>(
      'GET',
      `${this.#repoPath()}/git/ref/heads/${encodeURIComponent(this.branch)}`,
    )
    const baseSha = ref.object.sha
    for (const path of options.mustNotExist ?? []) {
      if (await this.#exists(path, baseSha)) {
        throw new GitHubError('conflict', 409, `${path} už existuje`)
      }
    }
    const base = await this.#request<GitCommitResponse>(
      'GET',
      `${this.#repoPath()}/git/commits/${baseSha}`,
    )
    const tree = await this.#request<ShaResponse>(
      'POST',
      `${this.#repoPath()}/git/trees`,
      undefined,
      {
        base_tree: base.tree.sha,
        tree: files.map((file) => ({
          path: file.path,
          mode: '100644',
          type: 'blob',
          content: file.content,
        })),
      },
    )
    const commit = await this.#request<ShaResponse>(
      'POST',
      `${this.#repoPath()}/git/commits`,
      undefined,
      { message, tree: tree.sha, parents: [baseSha] },
    )
    await this.#request('PATCH', refPath, undefined, { sha: commit.sha, force: false })
    return { commitSha: commit.sha }
  }

  async #exists(path: string, ref: string): Promise<boolean> {
    try {
      await this.#request('GET', this.#contentsPath(path), { ref })
      return true
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'not-found') return false
      throw error
    }
  }

  #repoPath(): string {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`
  }

  #contentsPath(path: string): string {
    const segments = path.split('/').filter(Boolean).map(encodeURIComponent)
    return `${this.#repoPath()}/contents/${segments.join('/')}`
  }

  async #request<T>(
    method: 'GET' | 'PUT' | 'POST' | 'PATCH',
    path: string,
    query?: Record<string, string>,
    body?: unknown,
  ): Promise<T> {
    const url = new URL(path, API_ORIGIN)
    // Pojistka: token se nikdy nesmí dostat na jiný server než GitHub API.
    if (url.origin !== API_ORIGIN) throw new Error(`Nepovolený cíl požadavku: ${url.origin}`)
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value)

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.#token}`,
      'X-GitHub-Api-Version': API_VERSION,
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    let response: Response
    try {
      response = await this.#fetch(url.toString(), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      })
    } catch (error) {
      throw new GitHubError('network', null, error instanceof Error ? error.message : String(error))
    }

    if (!response.ok) throw await toError(response)
    return (await response.json()) as T
  }
}

async function toError(response: Response): Promise<GitHubError> {
  let detail: string | undefined
  try {
    const data = (await response.json()) as { message?: unknown }
    if (typeof data.message === 'string') detail = data.message
  } catch {
    // Tělo chyby není JSON, stačí status.
  }
  const { status } = response
  const rateLimited =
    status === 429 ||
    (status === 403 &&
      (response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail ?? '')))

  if (rateLimited) return new GitHubError('rate-limited', status, detail)
  if (status === 401) return new GitHubError('unauthorized', status, detail)
  if (status === 403) return new GitHubError('forbidden', status, detail)
  if (status === 404) return new GitHubError('not-found', status, detail)
  if (status === 409) return new GitHubError('conflict', status, detail)
  // 422 vrací GitHub, když zápis chybí nebo nesedí `sha` existujícího souboru.
  // Posun větve, která se mezitím pohnula: „Update is not a fast forward“.
  if (status === 422 && /sha|fast.forward/i.test(detail ?? ''))
    return new GitHubError('conflict', status, detail)
  return new GitHubError('unknown', status, detail)
}

export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function decodeBase64Utf8(encoded: string): string {
  const binary = atob(encoded.replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

interface RepoResponse {
  full_name: string
  default_branch: string
  private: boolean
  permissions?: { push?: boolean }
}

interface ContentResponse {
  name: string
  path: string
  sha: string
  type: string
  content?: string
  encoding?: string
}

interface BlobResponse {
  content: string
}

interface CommitResponse {
  commit: { committer?: { date?: string } | null; author?: { date?: string } | null }
}

interface WriteResponse {
  content: { sha: string }
  commit: { sha: string }
}

interface RefResponse {
  object: { sha: string }
}

interface GitCommitResponse {
  tree: { sha: string }
}

interface ShaResponse {
  sha: string
}
