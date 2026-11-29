import { describe, expect, it } from 'vitest'
import { GitHubError } from '../lib/github'
import { CLASSIC_TOKEN_WARNING, LoginError, verifySession } from './auth'
import { REPO, fakeClients } from './test-utils'

const SESSION = { token: 'github_pat_x', owner: 'SuperEddie17', repo: 'task-manager' }

async function loginError(promise: Promise<unknown>): Promise<LoginError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof LoginError) return error
    throw error
  }
  throw new Error('Očekávána LoginError')
}

describe('verifySession', () => {
  it('platný fine-grained token projde bez varování', async () => {
    const result = await verifySession(SESSION, fakeClients().createClient)
    expect(result.repo).toEqual(REPO)
    expect(result.warnings).toEqual([])
  })

  it('klasický token projde s varováním', async () => {
    const result = await verifySession({ ...SESSION, token: 'ghp_abc' }, fakeClients().createClient)
    expect(result.warnings).toEqual([CLASSIC_TOKEN_WARNING])
  })

  it('token jen pro čtení odmítne', async () => {
    const { createClient } = fakeClients({ ...REPO, canPush: false })
    const error = await loginError(verifySession(SESSION, createClient))
    expect(error.message).toContain('jen číst')
    expect(error.invalidToken).toBe(true)
  })

  it.each([
    ['unauthorized', 'neplatný nebo vypršel', true],
    ['not-found', 'nemá přístup k repu SuperEddie17/task-manager', true],
    ['forbidden', 'Contents: Read and write', true],
    ['network', 'připojení', false],
    ['rate-limited', 'limit', false],
  ] as const)('%s → srozumitelná chyba', async (kind, text, invalidToken) => {
    const { createClient } = fakeClients(new GitHubError(kind, 400))
    const error = await loginError(verifySession(SESSION, createClient))
    expect(error.message).toContain(text)
    expect(error.invalidToken).toBe(invalidToken)
  })

  it('neočekávanou chybu zabalí', async () => {
    const { createClient } = fakeClients(new Error('boom'))
    const error = await loginError(verifySession(SESSION, createClient))
    expect(error.invalidToken).toBe(false)
  })
})
