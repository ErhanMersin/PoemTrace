import type { BackupData } from '../backup/backup'
import type { Version } from '../domain/types'
import type { Repo } from '../storage/repo'
import type { Hold } from './singleWindow'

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
  /** Makes a version under each of several, after the saves before it. All of them or none. */
  takeVersions: Repo['takeVersions']
  /** Puts a branch elsewhere among those next to it, in the order of the requests. */
  moveBranch: Repo['moveBranch']
  /**
   * Makes a version the current one, after the saves before it. False, with nothing changed, if it
   * is no longer `wanted` by then.
   */
  switchTo(poemId: string, versionId: string, wanted: () => boolean): Promise<boolean>
  deletePoem(poemId: string): Promise<void>
  /**
   * Reads a backup, then merges it after the saves before it. Only the merge is queued: a file may
   * take long to arrive, and no screen waits for that.
   */
  importBackup(read: () => Promise<BackupData>): ReturnType<Repo['importData']>
  /**
   * Undefined if no import is being read or merged. Else it resolves once none is: false if one of
   * them failed. Never rejects.
   */
  runningImport(): Promise<boolean> | undefined
  /** Resolves once everything asked for so far has been tried: true if all typed is stored. Never rejects. */
  settled(): Promise<boolean>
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

function isSave(entry: unknown): entry is Save {
  const { poemId, field, baseVersionId, value } = (entry ?? {}) as Partial<Record<keyof Save, unknown>>
  return (
    typeof poemId === 'string' &&
    (field === 'title' || field === 'text') &&
    (baseVersionId === null || typeof baseVersionId === 'string') &&
    typeof value === 'string'
  )
}

function parseJournal(content: string | null): Save[] {
  try {
    const entries: unknown = JSON.parse(content ?? '[]')
    return Array.isArray(entries) ? entries.filter(isSave) : []
  } catch {
    return []
  }
}

/**
 * `onFailing` hears after each round whether something typed could not be stored.
 *
 * `repo` refuses writes once `hold` is lost, and so does this for the journal: from then on it is
 * the new window's, which has already stored what this one left in it.
 *
 * `journal` holds what is not in the database yet. A database write takes some milliseconds and dies
 * with the page, while localStorage has the text before the key press is over. What is found there
 * at the start was typed just before the app closed, and is stored first.
 */
export function createAutosave(
  repo: Repo,
  onFailing: (failing: boolean) => void,
  hold: Hold,
  journal: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
): Autosave {
  /** By keyOf. Failed ones stay and are tried again with the next save. */
  const unsaved = new Map<string, Save>()
  /** Left by the last window. What finds no place stays in the journal for the next start. */
  const found = new Set(parseJournal(journal.getItem(JOURNAL_KEY)))
  let last: Promise<unknown> = Promise.resolve()
  let importing: Promise<boolean> | undefined

  function updateJournal(): void {
    if (!hold.held) return
    const saves = [...found, ...unsaved.values()]
    try {
      if (saves.length) journal.setItem(JOURNAL_KEY, JSON.stringify(saves))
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

  /** After database work. The window may have slept through it, so it asks before it writes. */
  async function report(failing: boolean): Promise<void> {
    if (!(await hold.confirm())) return
    updateJournal()
    onFailing(failing)
  }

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
    await report(failing)
  }

  function save(newest: Save): void {
    unsaved.set(keyOf(newest), newest)
    updateJournal()
    void inOrder(storeUnsaved)
  }

  /** For values that have no place any more. */
  async function forget(isGone: (save: Save) => boolean): Promise<void> {
    for (const [key, save] of unsaved) if (isGone(save)) unsaved.delete(key)
    await report(unsaved.size > 0)
  }

  /**
   * The repo refused this text: its poem was deleted, or a version took its place. Unless a version
   * or the current draft has it already, it becomes that draft. False if there is another draft in its way.
   */
  async function placeRefused({ poemId, field, value }: Save): Promise<boolean> {
    const state = await repo.getPoem(poemId)
    if (!state || field === 'title' || !value || state.versions.some((v) => v.text === value)) return true
    const draft = state.drafts.find((d) => d.baseVersionId === state.currentVersionId)
    if (draft) return draft.text === value
    await repo.saveDraft(poemId, state.currentVersionId, value)
    return true
  }

  async function storeJournal(): Promise<void> {
    for (const save of found) {
      try {
        const placed = await write(save).then(
          () => true,
          (error: unknown) => {
            // A DOMException is the database failing, which may pass.
            if (error instanceof DOMException) throw error
            return placeRefused(save)
          },
        )
        if (placed) found.delete(save)
      } catch {
        found.delete(save)
        if (!unsaved.has(keyOf(save))) unsaved.set(keyOf(save), save)
      }
    }
    await report(unsaved.size > 0)
  }
  void inOrder(storeJournal)

  return {
    saveText: (poemId, baseVersionId, value) => save({ poemId, field: 'text', baseVersionId, value }),
    saveTitle: (poemId, value) => save({ poemId, field: 'title', baseVersionId: null, value }),

    takeVersion: ({ poemId, parentId, name, readText }) =>
      inOrder(async () => {
        await storeUnsaved()
        const version = await repo.takeVersion({ poemId, parentId, name, text: readText() })
        const parentText = keyOf({ poemId, field: 'text', baseVersionId: parentId })
        await forget((save) => keyOf(save) === parentText)
        return version
      }),

    takeVersions: (poemId, inputs) =>
      inOrder(async () => {
        await storeUnsaved()
        return repo.takeVersions(poemId, inputs)
      }),

    moveBranch: (id, place) => inOrder(() => repo.moveBranch(id, place)),

    switchTo: (poemId, versionId, wanted) =>
      inOrder(async () => {
        await storeUnsaved()
        if (!wanted()) return false
        await repo.setCurrent(poemId, versionId)
        return true
      }),

    deletePoem: (poemId) =>
      inOrder(async () => {
        await repo.deletePoem(poemId)
        await forget((save) => save.poemId === poemId)
      }),

    importBackup: (read) => {
      const imported = read().then((data) =>
        inOrder(async () => {
          await storeUnsaved()
          return repo.importData(data)
        }),
      )
      const succeeded = imported.then(
        () => true,
        () => false,
      )
      const all: Promise<boolean> = Promise.all([importing ?? true, succeeded]).then(([before, now]) => {
        if (importing === all) importing = undefined
        return before && now
      })
      importing = all
      return imported
    },
    runningImport: () => importing,

    settled: () =>
      inOrder(async () => {
        await storeUnsaved()
        return unsaved.size === 0
      }),
    unsavedText: (poemId, baseVersionId) => unsaved.get(keyOf({ poemId, field: 'text', baseVersionId }))?.value,
    unsavedTitle: (poemId) => unsaved.get(keyOf({ poemId, field: 'title', baseVersionId: null }))?.value,
  }
}
