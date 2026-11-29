import { describe, expect, it } from 'vitest'
import { GitHubError, type GitHubClient } from './github'
import { ItemNotFoundError, loadItem } from './detail'
import { fakeHubClient, fakeSha } from '../app/test-utils'

const FILES = {
  'projects/hub-app/tasks/hub-aaaaa.md': '---\nid: hub-aaaaa\nstatus: todo\n---\n# A\n',
  'projects/hub-app/stories/hub-bbbbb.md': '---\nid: hub-bbbbb\n---\n# B\n',
  'projects/hub-app/epics/hub-ccccc.md': '---\nid: hub-ccccc\n---\n# C\n',
}

describe('loadItem', () => {
  it.each([
    ['hub-aaaaa', 'task', 'projects/hub-app/tasks/hub-aaaaa.md'],
    ['hub-bbbbb', 'story', 'projects/hub-app/stories/hub-bbbbb.md'],
    ['hub-ccccc', 'epic', 'projects/hub-app/epics/hub-ccccc.md'],
  ])('najde %s jako %s', async (id, kind, path) => {
    const item = await loadItem(fakeHubClient(FILES), 'hub-app', id)
    expect(item).toMatchObject({ id, kind, path, sha: fakeSha(FILES[path as keyof typeof FILES]) })
    expect(item.content).toBe(FILES[path as keyof typeof FILES])
    expect(item.parsed.fields.id).toBe(id)
  })

  it('neexistující ID', async () => {
    await expect(loadItem(fakeHubClient(FILES), 'hub-app', 'hub-zzzzz')).rejects.toBeInstanceOf(
      ItemNotFoundError,
    )
  })

  it('jiné chyby propustí', async () => {
    const client = {
      readFile: async () => {
        throw new GitHubError('network')
      },
    } as unknown as GitHubClient
    await expect(loadItem(client, 'x', 'y')).rejects.toMatchObject({ kind: 'network' })
  })
})
