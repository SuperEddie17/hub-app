import { describe, expect, it, vi } from 'vitest'
import {
  API_ORIGIN,
  GitHubClient,
  GitHubError,
  decodeBase64Utf8,
  encodeBase64Utf8,
  isConflict,
} from './github'

const REF = { owner: 'SuperEddie17', repo: 'task-manager' }

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

function clientWith(...responses: Array<Response | Error>) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => {
    const next = responses.shift()
    if (!next) throw new Error('Žádná další odpověď')
    if (next instanceof Error) throw next
    return next
  })
  return { client: new GitHubClient('tok_123', REF, { fetch }), fetch }
}

function call(fetch: ReturnType<typeof clientWith>['fetch'], index = 0) {
  const [url, init] = fetch.mock.calls[index]!
  return { url: new URL(url), init: init!, headers: init!.headers as Record<string, string> }
}

async function errorOf(promise: Promise<unknown>): Promise<GitHubError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof GitHubError) return error
    throw error
  }
  throw new Error('Očekávána chyba')
}

describe('base64 UTF-8', () => {
  it('zachová češtinu a emoji tam i zpět', () => {
    const text = 'Příliš žluťoučký kůň úpěl ďábelské ódy 🚀\n'
    expect(decodeBase64Utf8(encodeBase64Utf8(text))).toBe(text)
  })

  it('dekóduje base64 se zalomením řádků jako z GitHubu', () => {
    const encoded = encodeBase64Utf8('a'.repeat(200))
    const wrapped = encoded.replace(/(.{60})/g, '$1\n')
    expect(decodeBase64Utf8(wrapped)).toBe('a'.repeat(200))
  })
})

describe('GitHubClient', () => {
  it('odmítne prázdný token', () => {
    expect(() => new GitHubClient('  ', REF)).toThrow()
  })

  it('posílá token jen v hlavičce a jen na api.github.com', async () => {
    const { client, fetch } = clientWith(
      json(200, {
        full_name: 'SuperEddie17/task-manager',
        default_branch: 'main',
        private: true,
        permissions: { push: true },
      }),
    )
    await client.getRepo()
    const { url, headers, init } = call(fetch)
    expect(url.origin).toBe(API_ORIGIN)
    expect(url.pathname).toBe('/repos/SuperEddie17/task-manager')
    expect(url.toString()).not.toContain('tok_123')
    expect(headers.Authorization).toBe('Bearer tok_123')
    expect(headers['X-GitHub-Api-Version']).toBe('2022-11-28')
    expect(init.cache).toBe('no-store')
  })

  it('getRepo vrátí oprávnění k zápisu', async () => {
    const { client } = clientWith(
      json(200, {
        full_name: 'a/b',
        default_branch: 'main',
        private: true,
        permissions: { push: false },
      }),
    )
    expect(await client.getRepo()).toEqual({
      fullName: 'a/b',
      defaultBranch: 'main',
      private: true,
      canPush: false,
    })
  })

  it('listDir vrátí položky složky z větve hubu', async () => {
    const { client, fetch } = clientWith(
      json(200, [
        { name: 'hub-app', path: 'projects/hub-app', type: 'dir', sha: 's1' },
        { name: 'x.md', path: 'projects/x.md', type: 'file', sha: 's2' },
        { name: 'link', path: 'projects/link', type: 'symlink', sha: 's3' },
      ]),
    )
    const entries = await client.listDir('projects')
    expect(entries.map((e) => e.type)).toEqual(['dir', 'file', 'other'])
    const { url } = call(fetch)
    expect(url.pathname).toBe('/repos/SuperEddie17/task-manager/contents/projects')
    expect(url.searchParams.get('ref')).toBe('main')
  })

  it('lastCommitDate vrátí datum posledního commitu souboru ve větvi', async () => {
    const { client, fetch } = clientWith(
      json(200, [{ commit: { committer: { date: '2026-11-28T10:00:00Z' } } }]),
    )
    const date = await client.lastCommitDate('projects/hub-app/tasks/hub-a1b2c.md')
    expect(date?.toISOString()).toBe('2026-11-28T10:00:00.000Z')
    const { url } = call(fetch)
    expect(url.pathname).toBe('/repos/SuperEddie17/task-manager/commits')
    expect(url.searchParams.get('path')).toBe('projects/hub-app/tasks/hub-a1b2c.md')
    expect(url.searchParams.get('sha')).toBe('main')
    expect(url.searchParams.get('per_page')).toBe('1')
  })

  it('lastCommitDate bez commitů vrátí null', async () => {
    const { client } = clientWith(json(200, []))
    expect(await client.lastCommitDate('a.md')).toBeNull()
  })

  it('listDir na souboru vyhodí chybu', async () => {
    const { client } = clientWith(json(200, { name: 'a.md', path: 'a.md', type: 'file', sha: 's' }))
    expect((await errorOf(client.listDir('a.md'))).kind).toBe('unknown')
  })

  it('readFile dekóduje obsah a vrátí sha', async () => {
    const text = '---\nid: hub-x6v4q\ntitle: Kanban sloupce podle stavů\n---\n'
    const { client, fetch } = clientWith(
      json(200, {
        name: 'hub-x6v4q.md',
        path: 'projects/hub-app/tasks/hub-x6v4q.md',
        type: 'file',
        sha: 'abc',
        encoding: 'base64',
        content: encodeBase64Utf8(text),
      }),
    )
    const file = await client.readFile('projects/hub-app/tasks/hub-x6v4q.md')
    expect(file).toEqual({ path: 'projects/hub-app/tasks/hub-x6v4q.md', content: text, sha: 'abc' })
    expect(call(fetch).url.pathname).toBe(
      '/repos/SuperEddie17/task-manager/contents/projects/hub-app/tasks/hub-x6v4q.md',
    )
  })

  it('readFile dočte velký soubor přes Git Blobs API', async () => {
    const { client, fetch } = clientWith(
      json(200, {
        name: 'big.md',
        path: 'big.md',
        type: 'file',
        sha: 'big',
        encoding: 'none',
        content: '',
      }),
      json(200, { content: encodeBase64Utf8('velký obsah') }),
    )
    expect((await client.readFile('big.md')).content).toBe('velký obsah')
    expect(call(fetch, 1).url.pathname).toBe('/repos/SuperEddie17/task-manager/git/blobs/big')
  })

  it('enkóduje segmenty cesty', async () => {
    const { client, fetch } = clientWith(json(200, []))
    await client.listDir('docs/můj adresář/#1')
    expect(call(fetch).url.pathname).toBe(
      '/repos/SuperEddie17/task-manager/contents/docs/m%C5%AFj%20adres%C3%A1%C5%99/%231',
    )
  })

  it('writeFile pošle obsah, sha, větev a commit message', async () => {
    const { client, fetch } = clientWith(
      json(200, { content: { sha: 'new' }, commit: { sha: 'c1' } }),
    )
    const result = await client.writeFile('a.md', 'stav: hotovo ✓', 'old', 'hub-x6v4q: review')
    expect(result).toEqual({ sha: 'new', commitSha: 'c1' })
    const { init, headers } = call(fetch)
    expect(init.method).toBe('PUT')
    expect(headers['Content-Type']).toBe('application/json')
    const body = JSON.parse(init.body as string)
    expect(body).toEqual({
      message: 'hub-x6v4q: review',
      content: encodeBase64Utf8('stav: hotovo ✓'),
      branch: 'main',
      sha: 'old',
    })
  })

  describe('writeFiles', () => {
    const ok = () => [
      json(200, { object: { sha: 'base' } }),
      json(200, { tree: { sha: 'tree-base' } }),
      json(201, { sha: 'tree-new' }),
      json(201, { sha: 'commit-new' }),
      json(200, { object: { sha: 'commit-new' } }),
    ]
    const files = [
      { path: 'projects/web/PROJECT.md', content: 'Název: Web ✓' },
      { path: 'projects/web/ROADMAP.md', content: '# Roadmap' },
    ]

    it('zapíše víc souborů jedním commitem a posune větev bez force', async () => {
      const { client, fetch } = clientWith(...ok())
      const result = await client.writeFiles(files, 'web: založení projektu')
      expect(result).toEqual({ commitSha: 'commit-new' })
      const calls = fetch.mock.calls.map((_, i) => call(fetch, i))
      expect(calls.map((c) => `${c.init.method} ${c.url.pathname}`)).toEqual([
        'GET /repos/SuperEddie17/task-manager/git/ref/heads/main',
        'GET /repos/SuperEddie17/task-manager/git/commits/base',
        'POST /repos/SuperEddie17/task-manager/git/trees',
        'POST /repos/SuperEddie17/task-manager/git/commits',
        'PATCH /repos/SuperEddie17/task-manager/git/refs/heads/main',
      ])
      expect(JSON.parse(calls[2]!.init.body as string)).toEqual({
        base_tree: 'tree-base',
        tree: files.map((f) => ({
          path: f.path,
          mode: '100644',
          type: 'blob',
          content: f.content,
        })),
      })
      expect(JSON.parse(calls[3]!.init.body as string)).toEqual({
        message: 'web: založení projektu',
        tree: 'tree-new',
        parents: ['base'],
      })
      expect(JSON.parse(calls[4]!.init.body as string)).toEqual({ sha: 'commit-new', force: false })
    })

    it('mustNotExist ověří cestu v základním commitu', async () => {
      const [ref, ...rest] = ok()
      const { client, fetch } = clientWith(ref!, json(404, { message: 'Not Found' }), ...rest)
      await client.writeFiles(files, 'm', { mustNotExist: ['projects/web'] })
      const check = call(fetch, 1)
      expect(check.url.pathname).toBe('/repos/SuperEddie17/task-manager/contents/projects/web')
      expect(check.url.searchParams.get('ref')).toBe('base')
    })

    it('existující cesta z mustNotExist → konflikt, nic se nezapíše', async () => {
      const { client, fetch } = clientWith(
        json(200, { object: { sha: 'base' } }),
        json(200, [
          { name: 'PROJECT.md', path: 'projects/web/PROJECT.md', sha: 's', type: 'file' },
        ]),
      )
      const error = await errorOf(client.writeFiles(files, 'm', { mustNotExist: ['projects/web'] }))
      expect(error.kind).toBe('conflict')
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('větev se mezitím pohnula → konflikt', async () => {
      const responses = ok()
      responses[4] = json(422, { message: 'Update is not a fast forward' })
      const { client } = clientWith(...responses)
      expect((await errorOf(client.writeFiles(files, 'm'))).kind).toBe('conflict')
    })

    it('bez souborů nic nepošle', async () => {
      const { client, fetch } = clientWith()
      await expect(client.writeFiles([], 'm')).rejects.toThrow()
      expect(fetch).not.toHaveBeenCalled()
    })
  })

  it('writeFile nového souboru neposílá sha', async () => {
    const { client, fetch } = clientWith(
      json(201, { content: { sha: 'new' }, commit: { sha: 'c1' } }),
    )
    await client.writeFile('nový.md', 'x', null, 'hub-abcde: založení')
    expect(JSON.parse(call(fetch).init.body as string)).not.toHaveProperty('sha')
  })

  it('používá zadanou větev', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(200, []))
    await new GitHubClient('t', { ...REF, branch: 'dev' }, { fetch }).listDir('projects')
    expect(new URL(fetch.mock.calls[0]![0]).searchParams.get('ref')).toBe('dev')
  })

  describe('chyby', () => {
    it.each([
      [401, {}, { message: 'Bad credentials' }, 'unauthorized'],
      [403, {}, { message: 'Resource not accessible by personal access token' }, 'forbidden'],
      [
        403,
        { 'x-ratelimit-remaining': '0' },
        { message: 'API rate limit exceeded' },
        'rate-limited',
      ],
      [429, {}, { message: 'Too many requests' }, 'rate-limited'],
      [404, {}, { message: 'Not Found' }, 'not-found'],
      [409, {}, { message: 'a.md does not match abc' }, 'conflict'],
      [422, {}, { message: '"sha" wasn\'t supplied.' }, 'conflict'],
      [422, {}, { message: 'Invalid request' }, 'unknown'],
      [500, {}, { message: 'Server error' }, 'unknown'],
    ] as const)('%i → %s', async (status, headers, body, kind) => {
      const { client } = clientWith(json(status, body, headers))
      const error = await errorOf(client.writeFile('a.md', 'x', 'abc', 'm'))
      expect(error.kind).toBe(kind)
      expect(error.status).toBe(status)
      expect(error.detail).toBe(body.message)
      expect(error.message).not.toBe('')
    })

    it('výpadek sítě → network', async () => {
      const { client } = clientWith(new TypeError('Failed to fetch'))
      const error = await errorOf(client.listDir('projects'))
      expect(error.kind).toBe('network')
      expect(error.status).toBeNull()
    })

    it('chyba bez JSON těla', async () => {
      const { client } = clientWith(new Response('Bad gateway', { status: 502 }))
      const error = await errorOf(client.listDir('projects'))
      expect(error.kind).toBe('unknown')
      expect(error.detail).toBeUndefined()
    })

    it('isConflict rozpozná konflikt', async () => {
      const { client } = clientWith(json(409, { message: 'conflict' }))
      const error = await errorOf(client.writeFile('a.md', 'x', 'abc', 'm'))
      expect(isConflict(error)).toBe(true)
      expect(isConflict(new Error('x'))).toBe(false)
    })
  })
})
