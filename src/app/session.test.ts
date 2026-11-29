import { afterEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, clearSession, loadSession, parseRepo, saveSession } from './session'

const SESSION = { token: 'github_pat_x', owner: 'SuperEddie17', repo: 'task-manager' }

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('session', () => {
  it('bez uloženého přihlášení vrátí null', () => {
    expect(loadSession()).toBeNull()
  })

  it('zapamatované přihlášení jde do localStorage', () => {
    saveSession(SESSION, true)
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(loadSession()).toEqual(SESSION)
  })

  it('nezapamatované přihlášení jde do sessionStorage', () => {
    saveSession(SESSION, false)
    expect(sessionStorage.getItem(STORAGE_KEY)).not.toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(loadSession()).toEqual(SESSION)
  })

  it('nové uložení smaže to předchozí v druhém úložišti', () => {
    saveSession(SESSION, true)
    saveSession({ ...SESSION, token: 'jiny' }, false)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(loadSession()?.token).toBe('jiny')
  })

  it('clearSession smaže token z obou úložišť', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SESSION))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(SESSION))
    clearSession()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('poškozený záznam ignoruje', () => {
    localStorage.setItem(STORAGE_KEY, '{nevalidní')
    expect(loadSession()).toBeNull()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: '' }))
    expect(loadSession()).toBeNull()
  })
})

describe('parseRepo', () => {
  it.each([
    ['SuperEddie17/task-manager', { owner: 'SuperEddie17', repo: 'task-manager' }],
    ['  a/b.c_d  ', { owner: 'a', repo: 'b.c_d' }],
    [
      'https://github.com/SuperEddie17/task-manager',
      { owner: 'SuperEddie17', repo: 'task-manager' },
    ],
    [
      'https://github.com/SuperEddie17/task-manager.git/',
      { owner: 'SuperEddie17', repo: 'task-manager' },
    ],
  ])('%s', (input, expected) => {
    expect(parseRepo(input)).toEqual(expected)
  })

  it.each(['', 'jen-repo', 'a/b/c', '-a/b', 'a b/c', 'https://evil.example/a/b'])(
    'odmítne %s',
    (input) => {
      expect(parseRepo(input)).toBeNull()
    },
  )
})
