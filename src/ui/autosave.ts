import type { Version } from '../domain/types'
import type { Repo } from '../storage/repo'

/**
 * Stores what is typed, at once and in order. It outlives the screens, so leaving one right after
 * typing loses nothing; screens wait for settled() before they read.
 */
export interface Autosave {
  saveText(poemId: string, baseVersionId: string | null, text: string): void
  saveTitle(poemId: string, title: string): void
  /**
   * Waits for the saves before it, then reads the text and makes the version. Nothing typed on the
   * parent is stored after that, so the caller saves later changes under the new version.
   */
  takeVersion(input: {
    poemId: string
    parentId: string | null
    name: string
    readText: () => string
  }): Promise<Version>
  deletePoem(poemId: string): Promise<void>
  /** Resolves once everything typed so far has been tried; never rejects. */
  settled(): Promise<void>
  /** What could not be stored yet. It is newer than what the repo returns. */
  unsavedText(poemId: string, baseVersionId: string | null): string | undefined
  unsavedTitle(poemId: string): string | undefined
}

/** A field's newest value. A text has the version it was typed on, null before the first one. */
interface Save {
  poemId: string
  field: 'title' | 'text'
  baseVersionId: string | null
  value: string
}

const JOURNAL_KEY = 'poemtrace-unsaved'

const keyOf = ({ poemId, field, baseVersionId }: Omit<Save, 'value'>) => `${poemId}/${field}/${baseVersionId ?? ''}`

/**
 * `onFailing` hears after each round whether something typed could not be stored.
 *
 * `journal` holds what is not in the database yet. A database write takes some milliseconds and dies
 * with the page, while localStorage has the text before the key press is over. What is found there
 * at the start was typed just before the app closed, and is stored first.
 */
export function createAutosave(
  repo: Repo,
  onFailing: (failing: boolean) => void,
  journal: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
): Autosave {
  /** By keyOf. Failed ones stay and are tried again with the next save. */
  const unsaved = new Map<string, Save>()
  let last: Promise<unknown> = Promise.resolve()

  function updateJournal(): void {
    try {
      if (unsaved.size) journal.setItem(JOURNAL_KEY, JSON.stringify([...unsaved.values()]))
      else journal.removeItem(JOURNAL_KEY)
    } catch {
      // The database is the real store; without the journal only its last milliseconds are exposed.
    }
  }

  function inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = last.then(work)
    last = result.catch(() => {})
    return result
  }

  const write = ({ poemId, field, baseVersionId, value }: Save) =>
    field === 'title' ? repo.renamePoem(poemId, value) : repo.saveDraft(poemId, baseVersionId, value)

  async function storeUnsaved(): Promise<void> {
    let failing = false
    for (const [key, save] of unsaved) {
      try {
        await write(save)
        if (unsaved.get(key) === save) unsaved.delete(key)
      } catch {
        failing = true
      }
    }
    updateJournal()
    onFailing(failing)
  }

  function save(newest: Save): void {
    unsaved.set(keyOf(newest), newest)
    updateJournal()
    void inOrder(storeUnsaved)
  }

  /** For values that have no place any more. */
  function forget(isGone: (save: Save) => boolean): void {
    for (const [key, save] of unsaved) if (isGone(save)) unsaved.delete(key)
    updateJournal()
    onFailing(unsaved.size > 0)
  }

  async function storeJournal(): Promise<void> {
    const found = JSON.parse(journal.getItem(JOURNAL_KEY) ?? '[]') as Save[]
    for (const save of found) {
      try {
        await write(save)
      } catch (error) {
        // A DOMException is the database failing. Otherwise the repo refused it: its poem was deleted,
        // or a version took its place, and trying again would never help.
        if (error instanceof DOMException && !unsaved.has(keyOf(save))) unsaved.set(keyOf(save), save)
      }
    }
    updateJournal()
    onFailing(unsaved.size > 0)
  }
  inOrder(storeJournal).catch(() => {})

  return {
    saveText: (poemId, baseVersionId, value) => save({ poemId, field: 'text', baseVersionId, value }),
    saveTitle: (poemId, value) => save({ poemId, field: 'title', baseVersionId: null, value }),

    takeVersion: ({ poemId, parentId, name, readText }) =>
      inOrder(async () => {
        await storeUnsaved()
        const version = await repo.takeVersion({ poemId, parentId, name, text: readText() })
        const parentText = keyOf({ poemId, field: 'text', baseVersionId: parentId })
        forget((save) => keyOf(save) === parentText)
        return version
      }),

    deletePoem: (poemId) =>
      inOrder(async () => {
        await repo.deletePoem(poemId)
        forget((save) => save.poemId === poemId)
      }),

    settled: () => inOrder(storeUnsaved),
    unsavedText: (poemId, baseVersionId) => unsaved.get(keyOf({ poemId, field: 'text', baseVersionId }))?.value,
    unsavedTitle: (poemId) => unsaved.get(keyOf({ poemId, field: 'title', baseVersionId: null }))?.value,
  }
}
