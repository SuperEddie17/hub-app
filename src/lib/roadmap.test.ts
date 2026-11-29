import { describe, expect, it } from 'vitest'
import { GitHubError, type GitHubClient } from './github'
import { loadRoadmap, roadmapPath } from './roadmap'
import { fakeHubClient } from '../app/test-utils'

describe('loadRoadmap', () => {
  it('přečte ROADMAP.md projektu', async () => {
    const client = fakeHubClient({ 'projects/hub-app/ROADMAP.md': '# Roadmap\n\n## Teď\n' })
    expect(await loadRoadmap(client, 'hub-app')).toBe('# Roadmap\n\n## Teď\n')
  })

  it('chybějící soubor vrátí null', async () => {
    expect(await loadRoadmap(fakeHubClient({}), 'hub-app')).toBeNull()
  })

  it('jinou chybu vyhodí', async () => {
    const client = {
      readFile: async () => {
        throw new GitHubError('network', 0)
      },
    } as unknown as GitHubClient
    await expect(loadRoadmap(client, 'hub-app')).rejects.toBeInstanceOf(GitHubError)
  })

  it('cesta je ve složce projektu', () => {
    expect(roadmapPath('me')).toBe('projects/me/ROADMAP.md')
  })
})
