import { useState } from 'preact/hooks'
import {
  KEY_MAX,
  KEY_MIN,
  ProjectInputError,
  createProject,
  projectSlug,
  validateNewProject,
  type ProjectErrors,
  type ProjectField,
} from '../lib/new-project'
import { PROJECTS_DIR, type Project } from '../lib/projects'
import { useHub } from './hub-context'
import { routeHref } from './route'

export interface NewProjectProps {
  /** Načtené projekty hubu, pro ověření klíče a složky ještě před zápisem. */
  projects: Project[]
  onCreated: (project: Project) => void
}

/** Formulář „Nový projekt“: založí projekt ze šablon hubu jedním commitem. */
export function NewProject({ projects, onCreated }: NewProjectProps) {
  const { client } = useHub()
  const [values, setValues] = useState<Record<ProjectField, string>>({
    title: '',
    key: '',
    repo: '',
  })
  const [errors, setErrors] = useState<ProjectErrors>({})
  const [busy, setBusy] = useState(false)
  const [writeError, setWriteError] = useState<string | null>(null)
  const projectsHref = routeHref({ name: 'projects' })
  const slug = projectSlug(values.title)

  function change(field: ProjectField, value: string) {
    setValues((v) => ({ ...v, [field]: value }))
    // Chyba u pole zmizí, jakmile ho uživatel opraví; znovu se ověří při odeslání.
    if (errors[field]) setErrors(({ [field]: _, ...rest }) => rest)
  }

  async function submit(event: Event) {
    event.preventDefault()
    setWriteError(null)
    const checked = validateNewProject(values, projects)
    if (!checked.ok) {
      setErrors(checked.errors)
      focusFirstError(checked.errors)
      return
    }
    setErrors({})
    setBusy(true)
    try {
      const project = await createProject(client, values)
      onCreated(project)
    } catch (e) {
      if (e instanceof ProjectInputError) {
        setErrors(e.errors)
        focusFirstError(e.errors)
      } else {
        setWriteError(e instanceof Error ? e.message : String(e))
      }
      setBusy(false)
    }
  }

  const fieldProps = (field: ProjectField) => ({
    id: `new-project-${field}`,
    name: field,
    value: values[field],
    onInput: (e: Event) => change(field, (e.currentTarget as HTMLInputElement).value),
    disabled: busy,
    autoComplete: 'off',
    'aria-invalid': errors[field] ? ('true' as const) : undefined,
    'aria-describedby': `new-project-${field}-hint${errors[field] ? ` new-project-${field}-error` : ''}`,
  })

  const fieldError = (field: ProjectField) =>
    errors[field] && (
      <span id={`new-project-${field}-error`} class="field-error">
        {errors[field]}
      </span>
    )

  return (
    <section>
      <nav class="subbar" aria-label="Navigace">
        <a class="button" href={projectsHref}>
          ← Projekty
        </a>
      </nav>
      <h2 class="section-title">Nový projekt</h2>

      <form class="new-item" onSubmit={submit} noValidate aria-busy={busy || undefined}>
        <div class="field">
          <label for="new-project-title">Název</label>
          <input {...fieldProps('title')} autoFocus enterKeyHint="next" />
          <span id="new-project-title-hint" class="field-hint">
            {slug ? (
              <>
                Složka <code>{`${PROJECTS_DIR}/${slug}/`}</code>
              </>
            ) : (
              'Z názvu vznikne složka projektu v hubu.'
            )}
          </span>
          {fieldError('title')}
        </div>

        <div class="field">
          <label for="new-project-key">Klíč</label>
          <input
            {...fieldProps('key')}
            autoCapitalize="none"
            spellcheck={false}
            enterKeyHint="next"
          />
          <span id="new-project-key-hint" class="field-hint">
            Prefix ID položek, např. <code>{values.key.trim() || 'web'}-k7f2q</code>. {KEY_MIN}–
            {KEY_MAX} znaků, malá písmena a číslice.
          </span>
          {fieldError('key')}
        </div>

        <div class="field">
          <label for="new-project-repo">
            Repo <span class="muted">(nepovinné)</span>
          </label>
          <input
            {...fieldProps('repo')}
            autoCapitalize="none"
            spellcheck={false}
            placeholder="owner/repo"
            enterKeyHint="done"
          />
          <span id="new-project-repo-hint" class="field-hint">
            Výchozí repo s kódem, Task ho může přepsat.
          </span>
          {fieldError('repo')}
        </div>

        <p class="field-hint">
          Vznikne ve stavu active podle šablon templates/PROJECT.md a templates/ROADMAP.md hubu,
          jedním commitem.
        </p>

        {writeError && (
          <p class="alert alert-error" role="alert">
            Projekt se nepodařilo založit. {writeError}
          </p>
        )}

        <div class="form-actions">
          <button type="submit" class="button button-primary" disabled={busy}>
            {busy ? 'Zakládám…' : 'Založit projekt'}
          </button>
          <a class="button" href={projectsHref}>
            Zrušit
          </a>
        </div>
      </form>
    </section>
  )
}

const FIELDS: ProjectField[] = ['title', 'key', 'repo']

function focusFirstError(errors: ProjectErrors) {
  const first = FIELDS.find((f) => errors[f])
  if (first) document.getElementById(`new-project-${first}`)?.focus()
}
