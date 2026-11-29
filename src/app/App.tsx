import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import { GitHubError } from '../lib/github'
import { LoginError, defaultCreateClient, verifySession, type CreateClient } from './auth'
import { HubContext, type Hub } from './hub-context'
import { Login } from './Login'
import { clearSession, loadSession, saveSession, type Session } from './session'

export interface AppProps {
  /** Pro testy; výchozí vytváří skutečný GitHub klient. */
  createClient?: CreateClient
}

type State =
  | { status: 'checking' }
  | { status: 'anonymous'; error: string | null }
  | { status: 'ready'; hub: Omit<Hub, 'logout'>; warnings: string[] }

export function App({ createClient = defaultCreateClient }: AppProps) {
  const [state, setState] = useState<State>(() =>
    loadSession() ? { status: 'checking' } : { status: 'anonymous', error: null },
  )

  // Uložený token se po startu ověří znovu; mohl mezitím vypršet nebo přijít o oprávnění.
  useEffect(() => {
    const stored = loadSession()
    if (!stored) return
    let cancelled = false
    verifySession(stored, createClient).then(
      ({ client, repo, warnings }) => {
        if (!cancelled) setState({ status: 'ready', hub: { client, repo }, warnings })
      },
      (error: unknown) => {
        if (cancelled) return
        if (error instanceof LoginError && error.invalidToken) {
          clearSession()
          setState({ status: 'anonymous', error: `Byl jsi odhlášen: ${error.message}` })
        } else {
          setState({
            status: 'anonymous',
            error: `${messageOf(error)} Uložené přihlášení zůstalo, obnov stránku pro další pokus.`,
          })
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [createClient])

  const login = useCallback(
    async (session: Session, remember: boolean) => {
      try {
        const { client, repo, warnings } = await verifySession(session, createClient)
        saveSession(session, remember)
        setState({ status: 'ready', hub: { client, repo }, warnings })
      } catch (error) {
        setState({ status: 'anonymous', error: messageOf(error) })
      }
    },
    [createClient],
  )

  const logout = useCallback(() => {
    clearSession()
    setState({ status: 'anonymous', error: null })
  }, [])

  const hub = useMemo<Hub | null>(
    () => (state.status === 'ready' ? { ...state.hub, logout } : null),
    [state, logout],
  )

  return (
    <div class="shell">
      <header class="topbar">
        <h1>Hub</h1>
        {hub && (
          <>
            <span class="topbar-repo">{hub.repo.fullName}</span>
            <button type="button" class="button" onClick={logout}>
              Odhlásit
            </button>
          </>
        )}
      </header>

      {state.status === 'checking' && (
        <main class="content">
          <p class="muted">Ověřuji přihlášení…</p>
        </main>
      )}

      {state.status === 'anonymous' && <Login onSubmit={login} error={state.error} />}

      {state.status === 'ready' && hub && (
        <HubContext.Provider value={hub}>
          <main class="content">
            {state.warnings.map((warning) => (
              <p key={warning} class="alert alert-warning">
                {warning}
              </p>
            ))}
            <p class="muted">
              Přihlášeno k {hub.repo.fullName}. Nástěnka přijde v dalších tascích.
            </p>
          </main>
        </HubContext.Provider>
      )}
    </div>
  )
}

function messageOf(error: unknown): string {
  if (error instanceof LoginError || error instanceof GitHubError) return error.message
  return 'Přihlášení selhalo kvůli neočekávané chybě.'
}
