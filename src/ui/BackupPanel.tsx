import type { ComponentChildren } from 'preact'
import { BackupError, parseBackup } from '../backup/backup'
import type { Autosave } from './autosave'
import { href } from './router'
import { JobResult, useJob } from './useJob'

const REMIND_FROM = 5
/** Far above any real backup. Reading much more could take the page down. */
const MAX_FILE_BYTES = 50 * 1024 * 1024
/** A file from a cloud drive may take a while; one that never comes must not hold up "Yenile" for ever. */
const READ_LIMIT_MS = 60_000

interface Props {
  autosave: Autosave
  /** Versions that are in no backup the user is known to have. */
  newVersions: number
  /** After an import: the list and the reminder are read again. */
  onChanged: () => Promise<void>
  /** The list itself, which goes between the reminder and the panel. */
  children: ComponentChildren
}

export function BackupPanel({ autosave, newVersions, onChanged, children }: Props) {
  const { result, busy, working, run, dismiss } = useJob()

  const restore = (file: File) =>
    run(async () => {
      if (file.size > MAX_FILE_BYTES) throw new BackupError('Dosya çok büyük, yüklenemedi. Hiçbir şey değişmedi.')
      const { poems, versions, renamed } = await autosave.importBackup(async () => parseBackup(await readText(file)))
      await onChanged()
      const about = renamed ? ` Aynı isimden zaten olduğu için ${renamed} şiirin adının sonuna sayı eklendi.` : ''
      return { text: `${poems} şiir, ${versions} versiyon eklendi.${about}` }
    }, 'Yedek yüklenemedi. Hiçbir şey değişmedi.')

  return (
    <>
      {newVersions >= REMIND_FROM && (
        <div class="backup-reminder" data-testid="backup-reminder">
          <p>Yedeği alınmamış {newVersions} versiyon var.</p>
          <a class="button" href={href({ screen: 'backup' })}>
            Yedek al
          </a>
        </div>
      )}
      {children}
      <section class="backup" aria-label="Yedek">
        <a class="button" href={href({ screen: 'backup' })}>
          Yedek al
        </a>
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
      <JobResult result={result}>
        <button class="button quiet" onClick={dismiss}>
          Kapat
        </button>
      </JobResult>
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
