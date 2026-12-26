import { useEffect, useState } from 'preact/hooks'
import { reloadKeepingHold } from './singleWindow'

/**
 * The service worker keeps the app usable without internet. A new version of the app installs beside
 * it and waits: an open app changes to it only when the user asks. Closed altogether, it opens with it.
 */

const CHECK_EVERY_MS = 60 * 60 * 1000

let registration: ServiceWorkerRegistration | undefined
let ready = false
const listeners = new Set<() => void>()

function announce(): void {
  ready = true
  for (const listener of listeners) listener()
}

function follow(found: ServiceWorkerRegistration): void {
  registration = found
  // While there is no active worker, the one installing is the first and not an update.
  const watch = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && found.active && found.active !== worker) announce()
    })
  if (found.waiting && found.active) announce()
  watch(found.installing)
  found.addEventListener('updatefound', () => watch(found.installing))
}

/** Once, at the start of the page. */
export function startUpdates(): void {
  // Missing on pages without HTTPS, though the types promise it.
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined
  if (!workers) return

  let controller = workers.controller
  workers.addEventListener('controllerchange', () => {
    // Another window switched to a newer version: this page still runs the old one.
    if (controller) announce()
    controller = workers.controller
  })

  // Failing leaves an app that works, just not offline.
  workers.register('./sw.js').then(follow, () => {})

  // An installed app may stay open for days without ever loading a page.
  let checkedAt = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !registration || Date.now() - checkedAt < CHECK_EVERY_MS) return
    checkedAt = Date.now()
    registration.update().catch(() => {}) // No internet, say. A later time will do.
  })
}

/** Whether a newer version than the one running is there. */
export function useUpdateReady(): boolean {
  const [shown, setShown] = useState(ready)
  useEffect(() => {
    const update = () => setShown(ready)
    listeners.add(update)
    update()
    return () => void listeners.delete(update)
  }, [])
  return shown
}

/** Loads the new version. Neither it takes over nor the page reloads while `maySafely` says no. */
export async function switchToNewVersion(maySafely: () => Promise<boolean>): Promise<void> {
  if (!(await maySafely())) return
  const waiting = registration?.waiting
  if (waiting) {
    await new Promise<void>((resolve) => {
      waiting.addEventListener('statechange', () => {
        if (waiting.state === 'activated' || waiting.state === 'redundant') resolve()
      })
      waiting.postMessage({ type: 'SKIP_WAITING' })
    })
    // Again, for what was typed meanwhile.
    if (!(await maySafely())) return
  }
  reloadKeepingHold()
}
