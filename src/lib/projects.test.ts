import { describe, expect, it } from 'vitest'
import { GitHubError, type GitHubClient } from './github'
import { loadProjects, sortProjects, toProjectStatus, withProject, type Project } from './projects'
import { DEFAULT_FILES, fakeHubClient } from '../app/test-utils'

describe('loadProjects', () => {
  it('načte projekty a seřadí aktivní, pozastavené, archivované a podle názvu', async () => {
    const files = {
      ...DEFAULT_FILES,
      'projects/zz/PROJECT.md': '---\nkey: zz\ntitle: Ánanas\nstatus: paused\n---\n',
    }
    const projects = await loadProjects(fakeHubClient(files))
    expect(projects.map((p) => [p.slug, p.status])).toEqual([
      ['hub-app', 'active'],
      ['me', 'active'],
      ['zz', 'paused'],
      ['old', 'archived'],
    ])
    expect(projects[0]).toEqual({
      slug: 'hub-app',
      key: 'hub',
      title: 'Hub App',
      status: 'active',
      repo: 'supereddie17/hub-app',
    })
  })

  it('řadí názvy česky', async () => {
    const files = {
      'projects/a/PROJECT.md': '---\ntitle: Čaj\nstatus: active\n---\n',
      'projects/b/PROJECT.md': '---\ntitle: Cukr\nstatus: active\n---\n',
      'projects/c/PROJECT.md': '---\ntitle: Dort\nstatus: active\n---\n',
    }
    expect((await loadProjects(fakeHubClient(files))).map((p) => p.title)).toEqual([
      'Cukr',
      'Čaj',
      'Dort',
    ])
  })

  it('složku bez PROJECT.md ukáže se stavem unknown a soubory v projects/ ignoruje', async () => {
    const files = {
      'projects/hub-app/PROJECT.md': DEFAULT_FILES['projects/hub-app/PROJECT.md']!,
      'projects/rozpracovane/tasks/x.md': '',
      'projects/README.md': '# readme',
    }
    const projects = await loadProjects(fakeHubClient(files))
    expect(projects.map((p) => [p.slug, p.title, p.status])).toEqual([
      ['hub-app', 'Hub App', 'active'],
      ['rozpracovane', 'rozpracovane', 'unknown'],
    ])
  })

  it('jiné chyby než 404 propustí dál', async () => {
    const client = {
      listDir: async () => [{ name: 'x', path: 'projects/x', type: 'dir', sha: 's' }],
      readFile: async () => {
        throw new GitHubError('network')
      },
    } as unknown as GitHubClient
    await expect(loadProjects(client)).rejects.toMatchObject({ kind: 'network' })
  })

  it('toProjectStatus', () => {
    expect(toProjectStatus('paused')).toBe('paused')
    expect(toProjectStatus('jiný')).toBe('unknown')
    expect(toProjectStatus(undefined)).toBe('unknown')
  })
})

describe('sortProjects a withProject', () => {
  const p = (slug: string, title: string, status: Project['status'] = 'active'): Project => ({
    slug,
    key: slug,
    title,
    status,
    repo: '',
  })
  const hub = p('hub-app', 'Hub App')
  const old = p('old', 'Archiv', 'archived')

  it('řadí podle stavu a názvu a nemění vstup', () => {
    const input = [old, p('zz', 'Žluté'), hub]
    expect(sortProjects(input).map((x) => x.slug)).toEqual(['hub-app', 'zz', 'old'])
    expect(input[0]).toBe(old)
  })

  it('doplní chybějící projekt na správné místo', () => {
    const web = p('web', 'Web')
    expect(withProject([hub, old], web).map((x) => x.slug)).toEqual(['hub-app', 'web', 'old'])
  })

  it('projekt, který v seznamu už je, nezdvojí a nepřepíše', () => {
    const stale = { ...hub, title: 'Jiný název' }
    expect(withProject([hub, old], stale)).toEqual([hub, old])
    expect(withProject([hub], null)).toEqual([hub])
  })
})
