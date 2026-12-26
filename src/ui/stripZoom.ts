import { useLayoutEffect, useRef } from 'preact/hooks'

/** From one version to the next, and from one branch to the one below, at zoom 1. */
export const STEP = 48
export const LANE = 44

const SMALLEST = 0.4
const LARGEST = 2.5
/** From here on there is room for the names. */
const NAMES_FROM = 1.5
const KEY = 'poemtrace-strip-zoom'

const clamp = (zoom: number): number => Math.min(LARGEST, Math.max(SMALLEST, zoom))

function storedZoom(): number {
  try {
    return clamp(Number(localStorage.getItem(KEY)) || 1)
  } catch {
    return 1
  }
}

function storeZoom(zoom: number): void {
  try {
    localStorage.setItem(KEY, String(zoom))
  } catch {
    // Then it starts at the usual size next time.
  }
}

/** A place in the tree, in columns and lanes, so that it means the same at any zoom. */
interface Spot {
  column: number
  lane: number
}

export interface Zoom {
  value: () => number
  /** Where a point of the screen is in the tree. */
  spotAt: (x: number, y: number) => Spot
}

/**
 * Two fingers make the strip larger and smaller as on a map: what is between them stays there. It
 * goes straight to the element, since drawing hundreds of versions again at every move would lag.
 *
 * `onResize` hears when the strip got another height for any other reason.
 */
export function useZoom(strip: { current: HTMLElement | null }, onResize: () => void): Zoom {
  const zoom = useRef<number | undefined>(undefined)
  zoom.current ??= storedZoom()
  const resized = useRef(onResize)
  resized.current = onResize
  const value = () => zoom.current!

  function spotAt(x: number, y: number): Spot {
    const element = strip.current!
    const { left, top } = element.getBoundingClientRect()
    // Column 0 is half the strip in.
    return {
      column: (x - left - element.clientWidth / 2 + element.scrollLeft) / (STEP * value()),
      lane: (y - top + element.scrollTop) / (LANE * value()),
    }
  }

  useLayoutEffect(() => {
    const element = strip.current!
    let height = element.clientHeight

    function show(): void {
      element.style.setProperty('--zoom', String(value()))
      element.toggleAttribute('data-names', value() >= NAMES_FROM)
    }

    function zoomTo(next: number, spot: Spot, x: number, y: number): void {
      zoom.current = clamp(next)
      show()
      height = element.clientHeight
      const { left, top } = element.getBoundingClientRect()
      element.scrollTo({
        left: spot.column * STEP * value() - (x - left - element.clientWidth / 2),
        top: spot.lane * LANE * value() - (y - top),
        behavior: 'instant',
      })
    }

    let pinch: { distance: number; zoom: number; spot: Spot } | undefined

    function fingers({ touches }: TouchEvent) {
      const [a, b] = [touches[0]!, touches[1]!]
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      }
    }

    function touched(event: TouchEvent): void {
      if (event.touches.length === 2) {
        const { x, y, distance } = fingers(event)
        pinch = { distance, zoom: value(), spot: spotAt(x, y) }
      } else if (pinch) {
        pinch = undefined
        storeZoom(value())
      }
    }

    function moved(event: TouchEvent): void {
      if (!pinch || event.touches.length !== 2) return
      if (event.cancelable) event.preventDefault()
      const { x, y, distance } = fingers(event)
      zoomTo((pinch.zoom * distance) / pinch.distance, pinch.spot, x, y)
    }

    // A pinch on a touchpad comes as this too.
    function wheeled(event: WheelEvent): void {
      if (!event.ctrlKey) return
      event.preventDefault()
      zoomTo(value() * Math.exp(-event.deltaY / 300), spotAt(event.clientX, event.clientY), event.clientX, event.clientY)
      storeZoom(value())
    }

    function pressed(event: KeyboardEvent): void {
      if (event.ctrlKey || event.metaKey || (event.key !== '+' && event.key !== '-')) return
      event.preventDefault()
      const { left, top, width } = element.getBoundingClientRect()
      const [x, y] = [left + width / 2, top + element.clientHeight / 2]
      zoomTo(value() * (event.key === '+' ? 1.25 : 0.8), spotAt(x, y), x, y)
      storeZoom(value())
    }

    const observer = new ResizeObserver(() => {
      if (element.clientHeight === height) return
      height = element.clientHeight
      resized.current()
    })

    show()
    height = element.clientHeight
    observer.observe(element)
    element.addEventListener('touchstart', touched, { passive: true })
    element.addEventListener('touchmove', moved, { passive: false })
    element.addEventListener('touchend', touched)
    element.addEventListener('touchcancel', touched)
    element.addEventListener('wheel', wheeled, { passive: false })
    element.addEventListener('keydown', pressed)
    return () => {
      observer.disconnect()
      element.removeEventListener('touchstart', touched)
      element.removeEventListener('touchmove', moved)
      element.removeEventListener('touchend', touched)
      element.removeEventListener('touchcancel', touched)
      element.removeEventListener('wheel', wheeled)
      element.removeEventListener('keydown', pressed)
    }
  }, [])

  return { value, spotAt }
}
