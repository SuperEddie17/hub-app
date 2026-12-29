import { describe, expect, it } from 'vitest'
import { fakeHubClient, type HubFiles, type WriteCall } from '../app/test-utils'
import { GitHubError, type GitHubClient } from './github'
import { parseItem } from './item'
import {
  MAX_PROJECT_ATTEMPTS,
  ProjectInputError,
  commitMessage,
  createProject,
  fillProjectTemplate,
  fillRoadmapTemplate,
  projectSlug,
  validateNewProject,
} from './new-project'
import type { Project } from './projects'
// Kopie šablon z `templates/` hubu 1:1.
import templateProject from './__fixtures__/template-project.md?raw'
import templateRoadmap from './__fixtures__/template-roadmap.md?raw'

const HUB_PROJECT: Project = {
  slug: 'hub-app',
  key: 'hub',
  title: 'Hub App',
  status: 'active',
  repo: 'supereddie17/hub-app',
}

const TEMPLATES: HubFiles = {
  'templates/PROJECT.md': templateProject,
  'templates/ROADMAP.md': templateRoadmap,
}

const projectFile = (key: string, title: string) =>
  `---\nkey: ${key}\ntitle: ${title}\nstatus: active\nrepo:\n---\n# ${title}\n`

function hub(extra: HubFiles = {}) {
  const files: HubFiles = {
    ...TEMPLATES,
    'projects/hub-app/PROJECT.md': projectFile('hub', 'Hub App'),
    ...extra,
  }
  const writes: WriteCall[] = []
  return { files, writes, client: fakeHubClient(files, undefined, writes) }
}

describe('projectSlug', () => {
  it.each([
    ['Hub App', 'hub-app'],
    ['Domácí účetnictví', 'domaci-ucetnictvi'],
    ['  Web — v2.0!  ', 'web-v2-0'],
    ['Žluťoučký kůň', 'zlutoucky-kun'],
    ['!!!', ''],
  ])('%s → %s', (title, slug) => {
    expect(projectSlug(title)).toBe(slug)
  })

  it('zkrátí dlouhý název bez pomlčky na konci', () => {
    const slug = projectSlug(`${'a'.repeat(39)} b`)
    expect(slug).toBe('a'.repeat(39))
  })
})

describe('validateNewProject', () => {
  const ok = (input: Parameters<typeof validateNewProject>[0]) =>
    validateNewProject(input, [HUB_PROJECT])

  it('platný vstup vrátí upravené hodnoty a slug', () => {
    expect(ok({ title: '  Domácí   účetnictví ', key: ' ucto ', repo: ' me/ucto ' })).toEqual({
      ok: true,
      value: {
        title: 'Domácí účetnictví',
        key: 'ucto',
        repo: 'me/ucto',
        slug: 'domaci-ucetnictvi',
      },
    })
  })

  it('repo je nepovinné', () => {
    const result = ok({ title: 'Web', key: 'web' })
    expect(result.ok && result.value.repo).toBe('')
  })

  it('prázdný vstup má chybu u názvu i klíče', () => {
    const result = ok({ title: ' ', key: '' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.title).toMatch(/název/)
    expect(result.errors.key).toMatch(/klíč/)
    expect(result.errors.repo).toBeUndefined()
  })

  it.each(['W', 'Web', 'web-app', '1web', 'webová', 'a'.repeat(11), 'web app'])(
    'odmítne klíč %s',
    (key) => {
      const result = ok({ title: 'Web', key })
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.errors.key).toMatch(/malá písmena/)
    },
  )

  it.each(['me', 'web', 'ab12', 'a'.repeat(10)])('přijme klíč %s', (key) => {
    expect(ok({ title: 'Web', key }).ok).toBe(true)
  })

  it('odmítne klíč, který už v hubu je', () => {
    const result = ok({ title: 'Web', key: 'hub' })
    expect(!result.ok && result.errors.key).toBe('Klíč hub už má projekt „Hub App“.')
  })

  it('odmítne název, jehož složka už v hubu je', () => {
    const result = ok({ title: 'HUB app', key: 'web' })
    expect(!result.ok && result.errors.title).toBe(
      'Složka projects/hub-app/ už v hubu je (projekt „Hub App“). Zvol jiný název.',
    )
  })

  it('odmítne název bez písmen a číslic a příliš dlouhý název', () => {
    expect(!ok({ title: '???', key: 'web' }).ok).toBe(true)
    const long = ok({ title: 'a'.repeat(81), key: 'web' })
    expect(!long.ok && long.errors.title).toMatch(/80/)
  })

  it.each(['repo', 'owner/', '/repo', 'owner/repo/x', 'https://github.com/a/b', 'own er/repo'])(
    'odmítne repo %s',
    (repo) => {
      const result = ok({ title: 'Web', key: 'web', repo })
      expect(!result.ok && result.errors.repo).toMatch(/owner\/repo/)
    },
  )
})

const VALUE = {
  title: 'Domácí účetnictví',
  key: 'ucto',
  repo: 'me/ucto',
  slug: 'domaci-ucetnictvi',
}

describe('šablony hubu', () => {
  it('PROJECT.md: key, title, status active, repo a nadpis, bez komentářů', () => {
    const text = fillProjectTemplate(templateProject, VALUE)
    expect(text).toBe(`---
key: ucto
title: Domácí účetnictví
status: active
repo: me/ucto
---
# Domácí účetnictví

## Shrnutí
Co to je a pro koho.

## Cíle
- ...

## Konvence
Jak se v repu s kódem pracuje: větve, testy, styl, build, jak ověřit změnu.
`)
    expect(parseItem(text).fields).toEqual({
      key: 'ucto',
      title: 'Domácí účetnictví',
      status: 'active',
      repo: 'me/ucto',
    })
  })

  it('PROJECT.md bez repa má prázdné pole repo', () => {
    const text = fillProjectTemplate(templateProject, { ...VALUE, repo: '' })
    expect(text).toContain('\nrepo:\n')
  })

  it('název s dvojtečkou se v hlavičce uvede v uvozovkách', () => {
    const text = fillProjectTemplate(templateProject, { ...VALUE, title: 'Web: v2' })
    expect(parseItem(text).fields.title).toBe('Web: v2')
  })

  it('šablona PROJECT.md bez pole key je chyba', () => {
    expect(() => fillProjectTemplate('# Nic\n', VALUE)).toThrow(/key/)
  })

  it('ROADMAP.md: nadpis s názvem, zbytek beze změny', () => {
    expect(fillRoadmapTemplate(templateRoadmap, VALUE.title)).toBe(
      templateRoadmap.replace('<Název projektu>', VALUE.title),
    )
  })

  it('commit message', () => {
    expect(commitMessage('web')).toBe('web: založení projektu')
  })
})

describe('createProject', () => {
  it('zapíše PROJECT.md a ROADMAP.md jedním commitem', async () => {
    const { client, writes, files } = hub()
    const project = await createProject(client, {
      title: 'Domácí účetnictví',
      key: 'ucto',
      repo: 'me/ucto',
    })
    expect(project).toEqual({
      slug: 'domaci-ucetnictvi',
      key: 'ucto',
      title: 'Domácí účetnictví',
      status: 'active',
      repo: 'me/ucto',
    })
    expect(writes.map((w) => [w.path, w.message])).toEqual([
      ['projects/domaci-ucetnictvi/PROJECT.md', 'domaci-ucetnictvi: založení projektu'],
      ['projects/domaci-ucetnictvi/ROADMAP.md', 'domaci-ucetnictvi: založení projektu'],
    ])
    expect(files['projects/domaci-ucetnictvi/PROJECT.md']).toBe(
      fillProjectTemplate(templateProject, VALUE),
    )
    expect(files['projects/domaci-ucetnictvi/ROADMAP.md']).toContain(
      '# Roadmap: Domácí účetnictví\n',
    )
  })

  it('chybný vstup vyhodí ProjectInputError s chybami u polí a nic nezapíše', async () => {
    const { client, writes } = hub()
    const error = await createProject(client, { title: 'Hub app', key: 'hub' }).catch((e) => e)
    expect(error).toBeInstanceOf(ProjectInputError)
    expect(Object.keys((error as ProjectInputError).errors).sort()).toEqual(['key', 'title'])
    expect(writes).toEqual([])
  })

  it('ověřuje proti aktuálnímu stavu hubu, ne proti seznamu v aplikaci', async () => {
    const { client, writes } = hub({ 'projects/web/PROJECT.md': projectFile('w', 'Web') })
    await expect(createProject(client, { title: 'Web', key: 'web' })).rejects.toThrow(
      /projects\/web\//,
    )
    expect(writes).toEqual([])
  })

  it('složka bez PROJECT.md se také počítá jako obsazená', async () => {
    const { client } = hub({ 'projects/web/ROADMAP.md': '# Roadmap' })
    await expect(createProject(client, { title: 'Web', key: 'web' })).rejects.toBeInstanceOf(
      ProjectInputError,
    )
  })

  it('chybějící šablona je srozumitelná chyba', async () => {
    const { client, files } = hub()
    delete files['templates/ROADMAP.md']
    await expect(createProject(client, { title: 'Web', key: 'web' })).rejects.toThrow(
      'V hubu chybí šablona templates/ROADMAP.md.',
    )
  })

  it('prázdný hub bez složky projects jde také', async () => {
    const writes: WriteCall[] = []
    const client = fakeHubClient({ ...TEMPLATES }, undefined, writes)
    await createProject(client, { title: 'První', key: 'prvni' })
    expect(writes).toHaveLength(2)
  })

  it('při konfliktu zkusí znovu a ověří vstup proti novému stavu', async () => {
    const { client, files } = hub()
    const real = client.writeFiles.bind(client)
    let calls = 0
    ;(client as { writeFiles: GitHubClient['writeFiles'] }).writeFiles = async (...args) => {
      calls++
      if (calls === 1) {
        // Mezitím někdo založil projekt se stejným klíčem.
        files['projects/jiny/PROJECT.md'] = projectFile('web', 'Jiný')
        throw new GitHubError('conflict', 422)
      }
      return real(...args)
    }
    const error = await createProject(client, { title: 'Web', key: 'web' }).catch((e) => e)
    expect(calls).toBe(1)
    expect((error as ProjectInputError).errors.key).toBe('Klíč web už má projekt „Jiný“.')
  })

  it('po opakovaných konfliktech to vzdá', async () => {
    const { client } = hub()
    let calls = 0
    ;(client as { writeFiles: GitHubClient['writeFiles'] }).writeFiles = async () => {
      calls++
      throw new GitHubError('conflict', 422)
    }
    await expect(createProject(client, { title: 'Web', key: 'web' })).rejects.toThrow(
      /opakovaně změnil/,
    )
    expect(calls).toBe(MAX_PROJECT_ATTEMPTS)
  })

  it('jiná chyba zápisu se nepřebalí', async () => {
    const { client } = hub()
    ;(client as { writeFiles: GitHubClient['writeFiles'] }).writeFiles = async () => {
      throw new GitHubError('forbidden', 403)
    }
    await expect(createProject(client, { title: 'Web', key: 'web' })).rejects.toMatchObject({
      kind: 'forbidden',
    })
  })
})
