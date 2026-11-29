import type { Project, ProjectStatus } from '../lib/projects'

const STATUS_LABEL: Record<ProjectStatus, string> = {
  active: 'aktivní',
  paused: 'pozastavený',
  archived: 'archivovaný',
  unknown: 'neznámý stav',
}

export interface ProjectPickerProps {
  projects: Project[]
  selected: string | null
  onSelect: (slug: string) => void
}

export function ProjectPicker({ projects, selected, onSelect }: ProjectPickerProps) {
  if (projects.length === 0) {
    return <p class="muted">V hubu zatím nejsou žádné projekty.</p>
  }
  return (
    <ul class="project-list" aria-label="Projekty">
      {projects.map((project) => (
        <li key={project.slug}>
          <button
            type="button"
            class={`project project-${project.status}`}
            aria-current={project.slug === selected ? 'true' : undefined}
            onClick={() => onSelect(project.slug)}
          >
            <span class="project-title">{project.title}</span>
            <span class="project-meta">
              {project.key && <code class="project-key">{project.key}</code>}
              <span class={`badge badge-${project.status}`}>{STATUS_LABEL[project.status]}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
