import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { switchToNewVersion, useUpdateReady } from './updates'

/**
 * The bar comes by itself, possibly under a finger that is already tapping. Such a tap ends within
 * this: a finger held down longer is a long press, which clicks nothing.
 */
const SETTLE_MS = 500

/**
 * Takes its own room at the foot of the screen, so it covers nothing. `maySafely` says whether the
 * page may be reloaded now.
 */
export function UpdateBar({ maySafely }: { maySafely: () => Promise<boolean> }) {
  const ready = useUpdateReady()
  const [switching, setSwitching] = useState(false)
  const busy = useRef(false)
  const shownAt = useRef(0)
  useLayoutEffect(() => {
    if (ready) shownAt.current = performance.now()
  }, [ready])
  if (!ready) return null

  async function renew(event: MouseEvent) {
    // A click from a key or an assistive tool has no detail, and was not aimed at what was there before.
    if (event.detail > 0 && event.timeStamp - shownAt.current < SETTLE_MS) return
    if (busy.current) return
    busy.current = true
    setSwitching(true)
    await switchToNewVersion(maySafely)
    busy.current = false
    setSwitching(false)
  }

  return (
    <div class="update-bar" role="status">
      <p>Yeni sürüm hazır</p>
      <button class="button" aria-disabled={switching} onClick={renew}>
        Yenile
      </button>
    </div>
  )
}
