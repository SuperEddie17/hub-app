import { STATUS_TITLES } from '../lib/board'
import { KIND_LABEL } from '../lib/detail'
import { routeHref } from './route'
import type { HierarchyLoad } from './use-hierarchy'

export interface ItemChildrenProps {
  slug: string
  /** ID Epicu nebo Story. */
  id: string
  /** Hierarchie načtená detailem; chyba tady detail položky neshodí. */
  load: HierarchyLoad
  onRetry: () => void
}

/** Přímé děti Epicu (Story a Tasky) nebo Story (Tasky) s postupem. */
export function ItemChildren({ slug, id, load, onRetry }: ItemChildrenProps) {
  const node = load.status === 'loaded' ? load.hierarchy.byId.get(id) : undefined
  const progress = node?.progress

  return (
    <section class="detail-section" aria-label="Děti">
      <div class="detail-section-head">
        <h3>Děti</h3>
        {progress && progress.total > 0 && (
          <span class="progress-text" aria-label="Postup">
            {progress.done}/{progress.total} hotovo
          </span>
        )}
        <a class="button button-small" href={routeHref({ name: 'board', slug, parent: id })}>
          Na nástěnce
        </a>
      </div>

      {load.status === 'loading' && <p class="muted">Načítám děti…</p>}

      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Děti se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={onRetry}>
            Zkusit znovu
          </button>
        </div>
      )}

      {load.status === 'loaded' && progress && progress.total > 0 && (
        <div
          class="progress"
          role="progressbar"
          aria-label="Hotové děti"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <span style={{ width: `${(progress.done / progress.total) * 100}%` }} />
        </div>
      )}

      {load.status === 'loaded' &&
        (node && node.children.length ? (
          <ul class="children">
            {node.children.map(({ item, progress: childProgress }) => (
              <li key={item.id} class="child" data-status={item.status}>
                <a class="child-link" href={routeHref({ name: 'item', slug, id: item.id })}>
                  <span class="badge">{KIND_LABEL[item.kind]}</span>
                  <code class="child-id">{item.id}</code>
                  <span class="child-title">{item.title}</span>
                  <span class="child-meta">
                    {childProgress && childProgress.total > 0 && (
                      <span class="progress-text">
                        {childProgress.done}/{childProgress.total}
                      </span>
                    )}
                    <span class="child-status">{STATUS_TITLES[item.status] ?? item.status}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">Zatím žádné.</p>
        ))}
    </section>
  )
}
