import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { BackupError, parseBackup, type BackupData } from '../backup/backup'
import type { PoemSummary, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { screenChanged } from './secondTap'
import { hasDraft } from './usePoem'

const REMIND_FROM = 5
/** Far above any real backup. Reading much more could take the page down. */
const MAX_FILE_BYTES = 50 * 1024 * 1024
/** The browser may still be reading the file for a while after the click that saves it. */
const REVOKE_AFTER_MS = 60_000

interface Result {
  text: string
  failed?: boolean
}

interface Props {
  repo: Repo
  autosave: Autosave
  /** What the list shows. A change in it can change whether the reminder is due. */
  poems: PoemSummary[]
  onImported: () => Promise<void>
  /** The list itself, which goes between the reminder and the panel. */
  children: ComponentChildren
}

export function BackupPanel({ repo, autosave, poems, onImported, children }: Props) {
  const [newVersions, setNewVersions] = useState(0)
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(false)
  const working = useRef(false)

  async function countNewVersions() {
    try {
      setNewVersions(await repo.versionsSinceBackup())
    } catch {
      // Only the reminder depends on it; the list and the panel work without.
    }
  }
  useEffect(() => void countNewVersions(), [poems])

  /** One job at a time. Its outcome is shown, or `failure` for an error that has no words of its own. */
  async function run(job: () => Promise<string>, failure: string) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setResult(undefined)
    let outcome: Result
    try {
      outcome = { text: await job() }
    } catch (error) {
      outcome = { text: error instanceof BackupError ? error.message : failure, failed: true }
    }
    // What is under the finger may move now.
    screenChanged()
    setResult(outcome)
    working.current = false
    setBusy(false)
  }

  /** Poems whose newest text is in no version, whether or not it could be stored. */
  async function countDrafts(): Promise<number> {
    let count = 0
    for (const { poem } of await repo.listPoems()) {
      const state = await repo.getPoem(poem.id)
      if (!state) continue
      const unfinished = state.versions.length
        ? state.versions.some((version) => hasDraft(state, autosave, version))
        : (autosave.unsavedText(poem.id, null) ?? state.text) !== ''
      if (unfinished) count++
    }
    return count
  }

  const backUp = () =>
    run(async () => {
      await autosave.settled()
      const data = await repo.exportData()
      const drafts = await countDrafts()
      const leftOut = drafts ? ` ${drafts} şiirde versiyon alınmamış taslak var, yedeğe girmez.` : ''
      if (!data.versions.length) return `Yedeklenecek versiyon yok.${leftOut}`

      download(data)
      try {
        await repo.markBackedUp(data.exportedAt)
        await countNewVersions()
      } catch {
        // The file is saved all the same; the reminder just stays.
      }
      return `Yedek indirildi. Telefonun dışında da bir yerde sakla, örneğin Google Drive'da.${leftOut}`
    }, 'Yedek alınamadı. Yeniden dene.')

  const restore = (file: File) =>
    run(async () => {
      if (file.size > MAX_FILE_BYTES) throw new BackupError('Dosya çok büyük, yüklenemedi. Hiçbir şey değişmedi.')
      const data = parseBackup(await file.text())
      await autosave.settled()
      const { addedPoems, addedVersions } = await repo.importData(data)
      await onImported()
      if (!addedPoems && !addedVersions) return 'Her şey zaten güncel.'
      return `${addedPoems} şiir, ${addedVersions} versiyon eklendi.`
    }, 'Yedek yüklenemedi. Hiçbir şey değişmedi.')

  return (
    <>
      {newVersions >= REMIND_FROM && (
        <div class="backup-reminder" data-testid="backup-reminder">
          <p>Son yedekten beri {newVersions} yeni versiyon var.</p>
          <button class="button" aria-disabled={busy} onClick={backUp}>
            Yedek al
          </button>
        </div>
      )}
      {children}
      <section class="backup" aria-label="Yedek">
        <button class="button" aria-disabled={busy} onClick={backUp}>
          Yedek al
        </button>
        {/* No `accept`: some Android file pickers grey out .json files. */}
        <label class="button file-button" aria-disabled={busy}>
          Yedekten yükle
          <input
            type="file"
            aria-disabled={busy}
            onClick={(event) => working.current && event.preventDefault()}
            onChange={(event) => {
              const input = event.currentTarget
              const file = input.files?.[0]
              // Or choosing the same file again would not be a change.
              input.value = ''
              if (file) void restore(file)
            }}
          />
        </label>
      </section>
      {/* Stays at the foot of the screen, in sight from whichever button was used. */}
      <div class={result ? 'backup-result shown' : 'backup-result'}>
        <p role="status">{result && !result.failed && result.text}</p>
        {result?.failed && (
          <p class="failure" role="alert">
            {result.text}
          </p>
        )}
      </div>
    </>
  )
}

/** The date where the user is, as in 2026-03-01. */
function localDate(at: number): string {
  const date = new Date(at)
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`
}

function download(data: BackupData): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `poemtrace-yedek-${localDate(data.exportedAt)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}
