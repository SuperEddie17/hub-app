import { GitHubClient, GitHubError, type RepoInfo } from '../lib/github'
import type { Session } from './session'

export type CreateClient = (session: Session) => GitHubClient

export const defaultCreateClient: CreateClient = (session) =>
  new GitHubClient(session.token, { owner: session.owner, repo: session.repo })

export interface VerifiedSession {
  client: GitHubClient
  repo: RepoInfo
  warnings: string[]
}

export class LoginError extends Error {
  /** `true`, když je token nebo jeho oprávnění k repu neplatné a nemá smysl ho držet. */
  readonly invalidToken: boolean

  constructor(message: string, invalidToken: boolean) {
    super(message)
    this.name = 'LoginError'
    this.invalidToken = invalidToken
  }
}

export const CLASSIC_TOKEN_WARNING =
  'Používáš klasický token, který má přístup ke všem tvým repům. Bezpečnější je fine-grained token jen pro repo hubu.'

/** Ověří, že token platí a smí do repa hubu číst i zapisovat. */
export async function verifySession(
  session: Session,
  createClient: CreateClient = defaultCreateClient,
): Promise<VerifiedSession> {
  const client = createClient(session)
  const fullName = `${session.owner}/${session.repo}`
  let repo: RepoInfo
  try {
    repo = await client.getRepo()
  } catch (error) {
    throw toLoginError(error, fullName)
  }
  if (!repo.canPush) {
    throw new LoginError(
      `Token smí repo ${fullName} jen číst. Nastav mu oprávnění Contents: Read and write.`,
      true,
    )
  }
  const warnings = /^ghp_/.test(session.token.trim()) ? [CLASSIC_TOKEN_WARNING] : []
  return { client, repo, warnings }
}

function toLoginError(error: unknown, fullName: string): LoginError {
  if (!(error instanceof GitHubError)) {
    return new LoginError('Přihlášení selhalo kvůli neočekávané chybě.', false)
  }
  switch (error.kind) {
    case 'unauthorized':
      return new LoginError('Token je neplatný nebo vypršel.', true)
    case 'not-found':
      return new LoginError(
        `Token nemá přístup k repu ${fullName}, nebo repo neexistuje. U fine-grained tokenu ho přidej do Repository access.`,
        true,
      )
    case 'forbidden':
      return new LoginError(
        `Token nemá oprávnění k repu ${fullName}. Nastav mu Contents: Read and write.`,
        true,
      )
    default:
      return new LoginError(error.message, false)
  }
}
