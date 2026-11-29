import { useEffect, useRef, useState } from 'preact/hooks'

/** Tažení karet: myš po posunu o `MOUSE_SLOP` px, dotyk po přidržení `HOLD_MS`. */
export const MOUSE_SLOP = 5
export const TOUCH_SLOP = 8
export const HOLD_MS = 350
const EDGE = 56
const EDGE_STEP = 14

export interface DragState {
  id: string
  /** Stav, ze kterého se karta táhne. */
  from: string
  /** Stavy (sloupce), kam karta smí. */
  allowed: ReadonlySet<string>
  /** Sloupec pod ukazatelem, nebo `null`. */
  over: string | null
  dx: number
  dy: number
}

export interface DragSubject {
  id: string
  status: string
}

export interface UseCardDragOptions<T extends DragSubject> {
  /** Cílové stavy karty podle workflow. */
  targetsOf: (item: T) => string[]
  /** Karta se pustila na povolený sloupec. */
  onDrop: (item: T, to: string) => void
}

interface Gesture<T extends DragSubject> {
  item: T
  startX: number
  startY: number
  x: number
  y: number
  touch: boolean
  active: boolean
  timer?: ReturnType<typeof setTimeout>
  scroller?: ReturnType<typeof setInterval>
  card: HTMLElement
}

const INTERACTIVE = 'select, button, input, textarea, label'

/** Sloupec pod bodem; tažená karta má `pointer-events: none`, takže ji ukazatel „prohlédne“. */
function columnAt(x: number, y: number): string | null {
  const el = document.elementFromPoint?.(x, y)
  return el?.closest('[data-status]')?.getAttribute('data-status') ?? null
}

export function useCardDrag<T extends DragSubject>({ targetsOf, onDrop }: UseCardDragOptions<T>) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const gesture = useRef<Gesture<T> | null>(null)
  const suppressClick = useRef(false)
  const latest = useRef({ targetsOf, onDrop })
  latest.current = { targetsOf, onDrop }
  const cleanup = useRef<(() => void) | null>(null)

  // Při odpojení nástěnky nesmí zůstat poslouchat okno.
  useEffect(() => () => cleanup.current?.(), [])

  function finish(drop: boolean) {
    const g = gesture.current
    cleanup.current?.()
    cleanup.current = null
    gesture.current = null
    if (!g) return
    clearTimeout(g.timer)
    clearInterval(g.scroller)
    if (!g.active) return
    // Klik, který po puštění přijde na odkaz, nesmí otevřít detail.
    suppressClick.current = true
    setTimeout(() => (suppressClick.current = false), 0)
    const over = columnAt(g.x, g.y)
    setDrag(null)
    if (drop && over && over !== g.item.status && latest.current.targetsOf(g.item).includes(over)) {
      latest.current.onDrop(g.item, over)
    }
  }

  function activate(g: Gesture<T>) {
    g.active = true
    const allowed = new Set(latest.current.targetsOf(g.item))
    setDrag({
      id: g.item.id,
      from: g.item.status,
      allowed,
      over: columnAt(g.x, g.y),
      dx: g.x - g.startX,
      dy: g.y - g.startY,
    })
    g.scroller = setInterval(() => autoScroll(g), 16)
  }

  /** U kraje okna (a u kraje nástěnky) posouvá, aby šlo dotáhnout kartu do vzdáleného sloupce. */
  function autoScroll(g: Gesture<T>) {
    const board = g.card.closest('.board')
    if (board) {
      const rect = board.getBoundingClientRect()
      if (g.x < rect.left + EDGE) board.scrollLeft -= EDGE_STEP
      else if (g.x > rect.right - EDGE) board.scrollLeft += EDGE_STEP
    }
    if (g.y < EDGE) window.scrollBy?.(0, -EDGE_STEP)
    else if (g.y > window.innerHeight - EDGE) window.scrollBy?.(0, EDGE_STEP)
    setDrag((d) => (d ? { ...d, over: columnAt(g.x, g.y) } : d))
  }

  function onPointerDown(event: PointerEvent, item: T) {
    if (gesture.current) return
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen'
    if (!touch && event.button !== 0) return
    const target = event.target as Element
    if (target.closest(INTERACTIVE)) return
    if (latest.current.targetsOf(item).length === 0) return
    const card = event.currentTarget as HTMLElement
    const g: Gesture<T> = {
      item,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      touch,
      active: false,
      card,
    }
    gesture.current = g
    if (touch) g.timer = setTimeout(() => activate(g), HOLD_MS)

    const move = (e: PointerEvent) => {
      g.x = e.clientX
      g.y = e.clientY
      const dist = Math.hypot(g.x - g.startX, g.y - g.startY)
      if (!g.active) {
        if (touch && dist > TOUCH_SLOP) {
          // Prst se pohnul dřív, než uplynulo přidržení: je to scroll, ne tažení.
          finish(false)
        } else if (!touch && dist > MOUSE_SLOP) {
          activate(g)
        }
        return
      }
      setDrag((d) =>
        d ? { ...d, over: columnAt(g.x, g.y), dx: g.x - g.startX, dy: g.y - g.startY } : d,
      )
    }
    const up = () => finish(true)
    const cancel = () => finish(false)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(false)
    }
    // Při aktivním tažení nesmí prst scrollovat stránku ani nástěnku.
    const touchMove = (e: TouchEvent) => {
      if (g.active && e.cancelable) e.preventDefault()
    }
    const menu = (e: Event) => {
      if (touch) e.preventDefault()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
    window.addEventListener('touchmove', touchMove, { passive: false })
    window.addEventListener('contextmenu', menu)
    cleanup.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
      window.removeEventListener('touchmove', touchMove)
      window.removeEventListener('contextmenu', menu)
    }
  }

  /** Props karty (`<li>`): zahájení tažení a potlačení kliknutí po tažení. */
  function cardProps(item: T) {
    return {
      onPointerDown: (e: PointerEvent) => onPointerDown(e, item),
      onClickCapture: (e: MouseEvent) => {
        if (suppressClick.current) {
          e.preventDefault()
          e.stopPropagation()
        }
      },
      onDragStart: (e: DragEvent) => e.preventDefault(),
    }
  }

  return { drag, cardProps }
}
