import type { EpicColor } from '../lib/epic-color'

/** Štítek Epicu v jeho barvě. Název je vždy vidět, dlouhý se zkrátí (celý v title). */
export function EpicChip({ title, color }: { title: string; color: EpicColor }) {
  return (
    <span class={`epic-chip epic-${color}`} title={`Epic: ${title}`} data-color={color}>
      <span class="visually-hidden">Epic: </span>
      <span class="epic-chip-name">{title}</span>
    </span>
  )
}
