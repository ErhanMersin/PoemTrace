import { useRef, useState } from 'preact/hooks'
import type { Autosave } from './autosave'
import type { Hold } from './singleWindow'
import { switchToNewVersion, useUpdateReady } from './updates'

/** Takes its own room at the foot of the screen, so it covers nothing. */
export function UpdateBar({ autosave, hold }: { autosave: Autosave; hold: Hold }) {
  const ready = useUpdateReady()
  const [switching, setSwitching] = useState(false)
  const busy = useRef(false)
  if (!ready) return null

  async function renew() {
    if (busy.current) return
    busy.current = true
    setSwitching(true)
    // Everything typed is stored, and no other window has taken the poems meanwhile.
    await switchToNewVersion(async () => (await autosave.settled()) && (await hold.confirm()))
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
