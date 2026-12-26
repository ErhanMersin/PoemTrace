import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { branchRows, type TreeRow } from '../domain/tree'
import type { Version } from '../domain/types'
import { dropPlace, moveItem } from './dropPlace'

/** This near to the top or bottom the list scrolls by itself, and at the edge itself this fast. */
const EDGE_PX = 64
const PX_PER_MS = 0.7
/** From here on the finger is going somewhere and did not just press. */
const MEANT_PX = 8
const SLIDE_MS = 160

/** What was moved and is not stored yet. */
export interface Moves {
  /** The versions under a parent in their new order, by the parent's id. */
  orders: Record<string, string[]>
  /** The branch in hand, or the last one that was. */
  id?: string
  held: boolean
}

const NONE: Moves = { orders: {}, held: false }

interface Drag {
  id: string
  ids: string[]
  from: number
  place: number
  heights: number[]
  /** How far up and down there are places for it. */
  highest: number
  lowest: number
  /** Where in the list, and where on the screen, the finger took hold. */
  grabbedAt: number
  startY: number
  y: number
  offset: number
  shift: number
  end: () => void
}

/**
 * Moves a branch, with all that grew from it, among those next to it. The others make room at once,
 * so what is seen while it is held is what letting go gives.
 *
 * Nothing is stored here: `moves` is what there is to store.
 */
export function useBranchDrag(list: { current: HTMLUListElement | null }) {
  const [moves, setMoves] = useState(NONE)
  const drag = useRef<Drag | undefined>(undefined)
  const tops = useRef(new Map<Element, number>())
  /** The rows just let go, and how far from their place. */
  const letGo = useRef<{ rows: Set<Element>; by: number } | undefined>(undefined)
  const focusAfter = useRef(false)

  const rowsOf = () => [...list.current!.children] as HTMLElement[]
  const recordTops = () => void (tops.current = new Map(rowsOf().map((row) => [row, row.offsetTop])))

  function follow({ offset, shift }: Drag) {
    list.current!.style.setProperty('--drag', `${offset - shift}px`)
  }

  // Where the order changed, the rows slide from where they were.
  useLayoutEffect(() => {
    if (drag.current) follow(drag.current)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const row of rowsOf()) {
      if (still || row.classList.contains('dragged')) continue
      const before = tops.current.get(row)
      const from = letGo.current?.rows.has(row) ? letGo.current.by : before === undefined ? 0 : before - row.offsetTop
      if (from) row.animate({ transform: [`translateY(${from}px)`, 'none'] }, { duration: SLIDE_MS, easing: 'ease-out' })
    }
    letGo.current = undefined
    recordTops()

    if (!focusAfter.current) return
    const handle = list.current!.querySelector<HTMLElement>('.dropped .tree-handle')
    handle?.focus({ preventScroll: true })
    handle?.closest('li')!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    focusAfter.current = false
  }, [moves])

  useLayoutEffect(() => () => drag.current?.end(), [])

  function start(event: PointerEvent, { id, parentId }: Version, ids: string[], rows: TreeRow[]) {
    if (drag.current || event.button !== 0) return
    const element = list.current!
    const elements = rowsOf()
    for (const row of elements) row.getAnimations().forEach((slide) => slide.finish())
    const mine = new Set<Element>()
    const heights = ids.map((sibling) => {
      const block = elements.slice(...branchRows(rows, sibling))
      if (sibling === id) block.forEach((row) => mine.add(row))
      return block.at(-1)!.getBoundingClientRect().bottom - block[0]!.getBoundingClientRect().top
    })
    const from = ids.indexOf(id)
    const sum = (some: number[]) => some.reduce((a, b) => a + b, 0)
    const { pointerId } = event
    let frame = 0
    let last = performance.now()

    const moving: Drag = {
      id,
      ids,
      from,
      place: from,
      heights,
      highest: -sum(heights.slice(0, from)),
      lowest: sum(heights.slice(from + 1)),
      grabbedAt: event.clientY + element.scrollTop,
      startY: event.clientY,
      y: event.clientY,
      offset: 0,
      shift: 0,
      end() {
        cancelAnimationFrame(frame)
        element.removeEventListener('pointermove', move)
        element.removeEventListener('pointerup', drop)
        element.removeEventListener('pointercancel', cancel)
        element.removeEventListener('lostpointercapture', cancel)
        removeEventListener('keydown', escape)
        drag.current = undefined
      },
    }

    function show(held: boolean) {
      setMoves({ orders: { ...moves.orders, [parentId!]: moveItem(ids, from, moving.place) }, id, held })
    }

    function track() {
      const offset = moving.y + element.scrollTop - moving.grabbedAt
      moving.offset = Math.min(moving.lowest, Math.max(moving.highest, offset))
      const { place, shift } = dropPlace(heights, from, moving.offset)
      moving.shift = shift
      if (place === moving.place) return follow(moving)
      moving.place = place
      show(true)
    }

    /** Only the way the finger went, and only until the last place the branch can have is in view. */
    function scroll(ms: number) {
      const { top, bottom } = element.getBoundingClientRect()
      const { y, startY, grabbedAt, offset, highest, lowest } = moving
      const held = grabbedAt + offset - element.scrollTop
      const speed = (depth: number) => Math.min(1, depth / EDGE_PX) * PX_PER_MS * ms
      const [above, below] = [top + EDGE_PX - y, y - (bottom - EDGE_PX)]
      if (above > 0 && y < startY - MEANT_PX && (offset > highest || held < top + EDGE_PX / 2)) element.scrollTop -= speed(above)
      else if (below > 0 && y > startY + MEANT_PX && (offset < lowest || held > bottom - EDGE_PX / 2)) element.scrollTop += speed(below)
    }

    function step(now: number) {
      scroll(Math.min(50, now - last))
      last = now
      track()
      frame = requestAnimationFrame(step)
    }

    function move(event: PointerEvent) {
      if (event.pointerId === pointerId) moving.y = event.clientY
    }

    function drop(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      moving.y = event.clientY
      track()
      letGo.current = { rows: mine, by: moving.offset - moving.shift }
      moving.end()
      show(false)
    }

    function cancel() {
      letGo.current = { rows: mine, by: moving.offset }
      moving.end()
      moving.place = from
      show(false)
    }

    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') cancel()
    }

    drag.current = moving
    recordTops()
    // Not the handle: its row goes to another place in the page, which would end the drag.
    element.setPointerCapture(pointerId)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', drop)
    element.addEventListener('pointercancel', cancel)
    element.addEventListener('lostpointercapture', cancel)
    addEventListener('keydown', escape)
    show(true)
    frame = requestAnimationFrame(step)
  }

  /** The same with the arrow keys. */
  function press(event: KeyboardEvent, { id, parentId }: Version, ids: string[]): void {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (!by) return
    event.preventDefault()
    const from = ids.indexOf(id)
    if (drag.current || !ids[from + by]) return
    recordTops()
    focusAfter.current = true
    setMoves({ orders: { ...moves.orders, [parentId!]: moveItem(ids, from, from + by) }, id, held: false })
  }

  /** Forgets the moves. If they were not stored, the branches slide back. */
  function forget(stored: boolean) {
    drag.current?.end()
    if (stored) tops.current.clear()
    else recordTops()
    setMoves(NONE)
  }

  return { moves, start, press, forget }
}
