import { useState } from 'preact/hooks'
import { STATUS_TITLES } from '../lib/board'
import { isWorkItem } from '../lib/detail'
import { subtree, type TreeNode } from '../lib/hierarchy'
import { KindBadge } from '../ui/KindBadge'
import { routeHref } from './route'
import type { HierarchyLoad } from './use-hierarchy'

export interface ItemTreeProps {
  slug: string
  /** ID Epicu nebo Story. */
  id: string
  load: HierarchyLoad
  onRetry: () => void
}

/**
 * Sekce Strom v detailu Epicu a Story: Story s jejich Tasky a Bugy odsazené pod
 * sebou. Vše je po otevření rozbalené, sbalení se neukládá.
 */
export function ItemTree({ slug, id, load, onRetry }: ItemTreeProps) {
  const [showCancelled, setShowCancelled] = useState(false)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const toggle = (nodeId: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(nodeId)) next.add(nodeId)
      return next
    })

  const nodes =
    load.status === 'loaded' ? subtree(load.hierarchy, id, { hideCancelled: !showCancelled }) : []

  return (
    <section class="detail-section" aria-label="Strom">
      <div class="detail-section-head">
        <h3>Strom</h3>
        <label class="check">
          <input
            type="checkbox"
            checked={showCancelled}
            onChange={(e) => setShowCancelled(e.currentTarget.checked)}
          />
          <span>Zobrazit zrušené</span>
        </label>
      </div>
      {load.status === 'loading' && <p class="muted">Načítám strom…</p>}
      {load.status === 'error' && (
        <div class="alert alert-error" role="alert">
          <p>Strom se nepodařilo načíst. {load.message}</p>
          <button type="button" class="button" onClick={onRetry}>
            Zkusit znovu
          </button>
        </div>
      )}
      {load.status === 'loaded' &&
        (nodes.length ? (
          <ul class="item-tree">
            {nodes.map((node) => (
              <TreeItem
                key={node.item.id}
                node={node}
                slug={slug}
                collapsed={collapsed}
                onToggle={toggle}
              />
            ))}
          </ul>
        ) : (
          <p class="muted">Strom je prázdný, zatím tu nejsou žádné Story ani Tasky.</p>
        ))}
    </section>
  )
}

interface TreeItemProps {
  node: TreeNode
  slug: string
  collapsed: ReadonlySet<string>
  onToggle: (id: string) => void
}

function TreeItem({ node, slug, collapsed, onToggle }: TreeItemProps) {
  const { item, progress, children } = node
  const expandable = !isWorkItem(item.kind) && children.length > 0
  const open = !collapsed.has(item.id)

  return (
    <li class="item-tree-node" data-status={item.status} data-kind={item.kind}>
      <div class="item-tree-row">
        {expandable ? (
          <button
            type="button"
            class="item-tree-toggle"
            aria-expanded={open}
            aria-label={`${open ? 'Sbalit' : 'Rozbalit'} ${item.id}`}
            onClick={() => onToggle(item.id)}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span class="item-tree-toggle item-tree-toggle-empty" aria-hidden="true" />
        )}
        <a class="item-tree-link" href={routeHref({ name: 'item', slug, id: item.id })}>
          <KindBadge kind={item.kind} />
          <code class="child-id">{item.id}</code>
          <span class="child-title">{item.title}</span>
          <span class="child-meta">
            {progress && progress.total > 0 && (
              <span class="progress-text" aria-label="Postup">
                {progress.done}/{progress.total}
              </span>
            )}
            <span class="child-status">{STATUS_TITLES[item.status] ?? item.status}</span>
          </span>
        </a>
      </div>
      {expandable && open && (
        <ul class="item-tree item-tree-nested">
          {children.map((child) => (
            <TreeItem
              key={child.item.id}
              node={child}
              slug={slug}
              collapsed={collapsed}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </li>
  )
}
