/** Longer than the gap between the two taps of a double tap. */
const DOUBLE_TAP_MS = 400
/** Farther than the second tap strays from the first. */
const DOUBLE_TAP_PX = 40

let first = { x: 0, y: 0, at: -Infinity }
let changedAt = -Infinity

/**
 * To be called when a screen or dialog gives way to what is then under the finger. The time counts
 * from here: on a slow phone the new screen may come well after the tap.
 */
export function screenChanged(): void {
  const now = performance.now()
  // Otherwise it was not the tap: the back button, say.
  if (now - first.at < DOUBLE_TAP_MS) changedAt = now
}

/**
 * Keeps the second tap of a double tap from pressing something on a screen that the first one has
 * just brought up. Taps elsewhere, keys, and double taps within one screen are left alone.
 */
export function guardSecondTaps(): void {
  let swallowing = false

  const isSecondTap = ({ clientX, clientY, timeStamp }: MouseEvent) =>
    timeStamp - changedAt < DOUBLE_TAP_MS && Math.hypot(clientX - first.x, clientY - first.y) <= DOUBLE_TAP_PX

  function swallow(event: MouseEvent) {
    event.preventDefault()
    event.stopPropagation()
  }

  // Decided when pressed: without mousedown the tap cannot move the focus or the cursor either.
  addEventListener(
    'mousedown',
    (event) => {
      swallowing = isSecondTap(event)
      if (swallowing) swallow(event)
    },
    true,
  )
  addEventListener(
    'click',
    (event) => {
      if (event.detail === 0) return // From a key or an assistive tool.
      if (swallowing) return swallow(event)
      first = { x: event.clientX, y: event.clientY, at: performance.now() }
      changedAt = -Infinity
    },
    true,
  )
}
