import type { ComponentChildren } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { BackupError, parseBackup, type BackupData } from '../backup/backup'
import type { Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { screenChanged } from './secondTap'
import { hasDraft } from './usePoem'

const REMIND_FROM = 5
/** Far above any real backup. Reading much more could take the page down. */
const MAX_FILE_BYTES = 50 * 1024 * 1024
/** The browser may still be reading the file for a while after the click that saves it. */
const REVOKE_AFTER_MS = 60_000
/** A file from a cloud drive may take a while; one that never comes must not hold up "Yenile" for ever. */
const READ_LIMIT_MS = 60_000

interface Result {
  text: string
  failed?: boolean
  /** Set while the user has not yet said that the file arrived: the `exportedAt` of that file. */
  unconfirmed?: number
}

interface Props {
  repo: Repo
  autosave: Autosave
  /** Versions that are in no backup the user is known to have. */
  newVersions: number
  /** After a backup or an import: the list and the reminder are read again. */
  onChanged: () => Promise<void>
  /** The list itself, which goes between the reminder and the panel. */
  children: ComponentChildren
}

export function BackupPanel({ repo, autosave, newVersions, onChanged, children }: Props) {
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(false)
  const working = useRef(false)

  /** One job at a time. Its outcome is shown, or `failure` for an error that has no words of its own. */
  async function run(job: () => Promise<Result>, failure: string) {
    if (working.current) return
    working.current = true
    setBusy(true)
    // A result that goes leaves what was under it in reach at once.
    screenChanged()
    setResult(undefined)
    let outcome: Result
    try {
      outcome = await job()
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

  /** The sentence about drafts, which a backup leaves out. A failing count must not cost the backup. */
  async function aboutDrafts(): Promise<string> {
    try {
      const drafts = await countDrafts()
      return drafts ? ` ${drafts} şiirde versiyon alınmamış taslak var, yedeğe girmez.` : ''
    } catch {
      return ' Taslaklar sayılamadı. Versiyon alınmamış taslak yedeğe girmez.'
    }
  }

  const backUp = () =>
    run(async () => {
      await autosave.settled()
      const data = await repo.exportData()
      if (!data.versions.length) return { text: `Yedeklenecek versiyon yok.${await aboutDrafts()}` }

      // The browser does not say whether the file was written, so only the user can.
      const name = download(data)
      return {
        text: `Yedek indiriliyor: ${name}. İndirilenler klasöründe dosyayı görünce “Dosya indi”ye dokun.${await aboutDrafts()}`,
        unconfirmed: data.exportedAt,
      }
    }, 'Yedek alınamadı. Yeniden dene.')

  const confirmArrived = (exportedAt: number) =>
    run(async () => {
      await repo.markBackedUp(exportedAt)
      await onChanged()
      return {
        text: "Yedek kaydedildi. Dosyayı telefonun dışında da bir yerde sakla, örneğin Google Drive'da.",
      }
    }, 'Yedek alındığı kaydedilemedi. Yeniden “Yedek al”a dokun.')

  function dismiss() {
    // The list shows through where the result was.
    screenChanged()
    setResult(undefined)
  }

  const restore = (file: File) =>
    run(async () => {
      if (file.size > MAX_FILE_BYTES) throw new BackupError('Dosya çok büyük, yüklenemedi. Hiçbir şey değişmedi.')
      const { addedPoems, addedVersions } = await autosave.importBackup(async () => parseBackup(await readText(file)))
      await onChanged()
      if (!addedPoems && !addedVersions) return { text: 'Her şey zaten güncel.' }
      return { text: `${addedPoems} şiir, ${addedVersions} versiyon eklendi.` }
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
        {result && (
          <div class="backup-result-buttons">
            {result.unconfirmed !== undefined && (
              <button class="button primary" onClick={() => void confirmArrived(result.unconfirmed!)}>
                Dosya indi
              </button>
            )}
            <button class="button quiet" onClick={dismiss}>
              Kapat
            </button>
          </div>
        )}
      </div>
    </>
  )
}

/** The file's content. Gives up after READ_LIMIT_MS; what arrives later is not loaded. */
function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const tooLong = () => reject(new BackupError('Dosya okunamadı, çok uzun sürdü. Hiçbir şey değişmedi. Yeniden dene.'))
    const timer = setTimeout(tooLong, READ_LIMIT_MS)
    file
      .text()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })
}

/** Date and time where the user is, as in 2026-03-01-0905: two backups of a day get two names. */
function localStamp(at: number): string {
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
  return `${day}-${two(date.getHours())}${two(date.getMinutes())}`
}

/** Hands the file to the browser and returns its name. Whether it gets written is not reported. */
function download(data: BackupData): string {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `poemtrace-yedek-${localStamp(data.exportedAt)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
  return link.download
}
