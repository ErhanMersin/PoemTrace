import type { Repo } from '../storage/repo'

/**
 * This window's right to the stored poems. Two windows writing side by side would overwrite each
 * other's texts and journal, so only one is active at a time.
 */
export interface Hold {
  /** False from the moment this window has heard that another one took over, and never true again. */
  readonly held: boolean
  /**
   * Asks the browser. A window that slept through the takeover may not have heard yet, so work that
   * continues after a wait asks before it writes.
   */
  confirm(): Promise<boolean>
}

const LOCK = 'poemtrace'
/** Most closing or reloading windows let go within this, so a normal reopen shows no message. */
const GRACE_MS = 500

/** Set across a reload of the active window, in the storage of that window alone. */
const RELOADING_KEY = 'poemtrace-reloading'

/**
 * For the active window only. A reload lets go of the poems for a moment, in which a waiting window
 * gets them; the reloaded page takes them back.
 */
export function reloadKeepingHold(): void {
  try {
    sessionStorage.setItem(RELOADING_KEY, 'yes')
  } catch {
    // Then the other window may keep them, and this one says so.
  }
  location.reload()
}

/** True once, on the page that such a reload brings. */
function isBackFromReload(): boolean {
  try {
    const reloading = sessionStorage.getItem(RELOADING_KEY) !== null
    sessionStorage.removeItem(RELOADING_KEY)
    return reloading
  } catch {
    return false
  }
}

const NO_LOCKS: Hold = { held: true, confirm: async () => true }

const holderId = async () => (await navigator.locks.query()).held?.find((lock) => lock.name === LOCK)?.clientId

/**
 * Calls `active` each time this window gets the poems, and `blocked` when it has to wait or loses
 * them. A waiting window goes on by itself when the other one closes.
 */
export function holdAlone(show: { active: (hold: Hold) => void; blocked: (takeOver: () => void) => void }): void {
  function claim(options: LockOptions, granted: () => void): void {
    let own: { held: boolean; confirm: () => Promise<boolean> } | undefined

    async function use(): Promise<void> {
      granted()
      const hold = { held: true, confirm: async () => hold.held }
      own = hold
      const me = await holderId()
      hold.confirm = async () => hold.held && (await holderId()) === me && hold.held
      if (hold.held) show.active(hold)
      await new Promise(() => {}) // Holds the lock until the window closes or another one steals it.
    }

    navigator.locks.request(LOCK, options, use).catch((error: unknown) => {
      if (own) {
        own.held = false
        queue(true)
      } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
        granted() // Or the blocked screen would still come, over the running app.
        show.active(NO_LOCKS)
      }
    })
  }

  function queue(blockedNow: boolean): void {
    const waiting = new AbortController()
    let done = false
    const stop = () => {
      done = true
      clearTimeout(timer)
    }
    const takeOver = () => {
      if (done) return
      stop()
      waiting.abort()
      claim({ steal: true }, () => {})
    }
    const timer = setTimeout(() => show.blocked(takeOver), GRACE_MS)
    if (blockedNow) show.blocked(takeOver)
    claim({ signal: waiting.signal }, stop)
  }

  // The types promise it, but older browsers and pages without HTTPS lack it.
  if (!(navigator.locks as LockManager | undefined)) show.active(NO_LOCKS)
  else if (isBackFromReload()) claim({ steal: true }, () => {})
  else queue(false)
}

/** What each method of the repo does. One missing here does not compile. */
const ACCESS: Record<keyof Repo, 'read' | 'write'> = {
  listPoems: 'read',
  createPoem: 'write',
  renamePoem: 'write',
  deletePoem: 'write',
  getPoem: 'read',
  saveDraft: 'write',
  takeVersion: 'write',
  takeVersions: 'write',
  renameVersion: 'write',
  orderBranches: 'write',
  setCurrent: 'write',
  exportData: 'read',
  importData: 'write',
  versionsSinceBackup: 'read',
  markBackedUp: 'write',
}

/** The repo for a window that may lose its hold: from then on every write is refused. */
export function guardWrites(repo: Repo, hold: Hold): Repo {
  const guard =
    <Args extends unknown[], Result>(write: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      if (!(await hold.confirm())) throw new Error('Şiirler başka bir pencerede açık')
      return write(...args)
    }
  const methods = Object.keys(ACCESS) as (keyof Repo)[]
  return Object.fromEntries(
    methods.map((name) => {
      const method = repo[name] as (...args: unknown[]) => Promise<unknown>
      return [name, ACCESS[name] === 'write' ? guard(method) : method]
    }),
  ) as unknown as Repo
}
