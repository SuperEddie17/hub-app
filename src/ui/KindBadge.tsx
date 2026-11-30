import { KIND_LABEL, type ItemKind } from '../lib/detail'

/** Ikona brouka; dědí barvu textu (`currentColor`), takže sedí ve světlém i tmavém režimu. */
export function BugIcon() {
  return (
    <svg
      class="bug-icon"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M8 2l1.9 1.9M16 2l-1.9 1.9" />
      <path d="M9 7.1V6a3 3 0 0 1 6 0v1.1" />
      <path d="M12 20a6 6 0 0 1-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3a6 6 0 0 1-6 6z" />
      <path d="M12 20v-9M6.5 13H2M17.5 13H22M6.5 18l-3 2M17.5 18l3 2M6.5 9l-3-2M17.5 9l3-2" />
    </svg>
  )
}

/** Štítek typu položky. Bug má vlastní barvu a ikonu brouka. */
export function KindBadge({ kind }: { kind: ItemKind }) {
  return (
    <span class={kind === 'bug' ? 'badge badge-bug' : 'badge'}>
      {kind === 'bug' && <BugIcon />}
      {KIND_LABEL[kind]}
    </span>
  )
}
