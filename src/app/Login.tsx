import { useState } from 'preact/hooks'
import { DEFAULT_HUB_REPO, parseRepo, type Session } from './session'

export interface LoginProps {
  onSubmit: (session: Session, remember: boolean) => Promise<void>
  /** Chyba posledního pokusu nebo důvod odhlášení. */
  error?: string | null
}

const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new'

export function Login({ onSubmit, error }: LoginProps) {
  const [token, setToken] = useState('')
  const [repo, setRepo] = useState(DEFAULT_HUB_REPO)
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function submit(event: Event) {
    event.preventDefault()
    const parsed = parseRepo(repo)
    if (!token.trim()) return setFormError('Vlož token.')
    if (!parsed) return setFormError('Repo zadej ve tvaru owner/repo.')
    setFormError(null)
    setBusy(true)
    try {
      await onSubmit({ token: token.trim(), ...parsed }, remember)
    } finally {
      setBusy(false)
    }
  }

  const shownError = formError ?? error

  return (
    <main class="content login">
      <form class="card" onSubmit={submit} noValidate>
        <h2>Přihlášení</h2>
        <p class="muted">
          Aplikace pracuje s hubem přes GitHub API. Token zůstává v tomto prohlížeči a posílá se jen
          na api.github.com.
        </p>

        <label class="field">
          <span>Fine-grained token</span>
          <input
            type="password"
            name="token"
            value={token}
            onInput={(e) => setToken(e.currentTarget.value)}
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            placeholder="github_pat_…"
            required
          />
        </label>

        <label class="field">
          <span>Repo hubu</span>
          <input
            type="text"
            name="repo"
            value={repo}
            onInput={(e) => setRepo(e.currentTarget.value)}
            autocapitalize="off"
            spellcheck={false}
            required
          />
        </label>

        <label class="check">
          <input
            type="checkbox"
            name="remember"
            checked={remember}
            onChange={(e) => setRemember(e.currentTarget.checked)}
          />
          <span>Zůstat přihlášen na tomto zařízení</span>
        </label>

        {shownError && (
          <p class="alert alert-error" role="alert">
            {shownError}
          </p>
        )}

        <button type="submit" class="button button-primary" disabled={busy}>
          {busy ? 'Ověřuji…' : 'Přihlásit'}
        </button>

        <details class="help">
          <summary>Jak vytvořit token</summary>
          <ol>
            <li>
              Otevři{' '}
              <a href={NEW_TOKEN_URL} target="_blank" rel="noopener noreferrer">
                nový fine-grained token
              </a>{' '}
              na GitHubu.
            </li>
            <li>
              V <b>Repository access</b> vyber <b>Only select repositories</b> a jen repo hubu.
            </li>
            <li>
              V <b>Permissions → Repository</b> nastav <b>Contents: Read and write</b> (Metadata:
              Read se přidá sám).
            </li>
            <li>Token vygeneruj a vlož sem.</li>
          </ol>
        </details>
      </form>
    </main>
  )
}
