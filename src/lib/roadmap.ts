import { GitHubError, type GitHubClient } from './github'
import { PROJECTS_DIR } from './projects'

export function roadmapPath(slug: string): string {
  return `${PROJECTS_DIR}/${slug}/ROADMAP.md`
}

/** Text `ROADMAP.md` projektu. Projekt bez Roadmapy vrátí `null`. */
export async function loadRoadmap(client: GitHubClient, slug: string): Promise<string | null> {
  try {
    return (await client.readFile(roadmapPath(slug))).content
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'not-found') return null
    throw error
  }
}
