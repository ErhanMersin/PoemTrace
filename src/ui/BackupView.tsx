import { useEffect, useState } from 'preact/hooks'
import type { BackupData } from '../backup/backup'
import type { PoemSummary, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { goUp } from './router'
import { UpLink } from './UpLink'
import { JobResult, useJob, type Result } from './useJob'
import { hasDraft, shownTitle } from './usePoem'

/** The browser may still be reading the file for a while after the click that saves it. */
const REVOKE_AFTER_MS = 60_000

interface Downloaded extends Result {
  /** What the file holds. The user has not yet said that it arrived. */
  unconfirmed?: { exportedAt: number; poemIds: string[] }
  finished?: boolean
}

/** Chooses the poems that go into a backup file, and hands the file to the browser. */
export function BackupView({ repo, autosave }: { repo: Repo; autosave: Autosave }) {
  const [shown, setShown] = useState<{ poems: PoemSummary[]; notBackedUp: Map<string, number> }>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const { result, busy, run, dismiss } = useJob<Downloaded>()

  async function load() {
    try {
      await autosave.settled()
      const [poems, notBackedUp] = await Promise.all([
        repo.listPoems(),
        repo.versionsNotBackedUp().catch(() => new Map<string, number>()),
      ])
      setShown({ poems, notBackedUp })
    } catch {
      setLoadFailed(true)
    }
  }
  useEffect(() => void load(), [])

  if (loadFailed) return <LoadFailed />
  if (!shown) return null
  const { poems, notBackedUp } = shown
  const possible = poems.filter(({ versionCount }) => versionCount > 0).map(({ poem }) => poem.id)
  const all = chosen.size === possible.length

  function toggle(id: string) {
    const next = new Set(chosen)
    if (!next.delete(id)) next.add(id)
    setChosen(next)
  }

  /** The sentence about drafts, which a backup leaves out. A failing count must not cost the backup. */
  async function aboutDrafts(poemIds: string[]): Promise<string> {
    try {
      let drafts = 0
      for (const id of poemIds) {
        const state = await repo.getPoem(id)
        if (state?.versions.some((version) => hasDraft(state, autosave, version))) drafts++
      }
      return drafts ? ` ${drafts} şiirde versiyon alınmamış taslak var, yedeğe girmez.` : ''
    } catch {
      return ' Taslaklar sayılamadı. Versiyon alınmamış taslak yedeğe girmez.'
    }
  }

  const backUp = () =>
    run(async () => {
      await autosave.settled()
      const data = await repo.exportData([...chosen])
      const poemIds = data.poems.map((poem) => poem.id)
      // The browser does not say whether the file was written, so only the user can.
      const name = download(data)
      return {
        text: `Yedek indiriliyor: ${name}. İndirilenler klasöründe dosyayı görünce “Dosya indi”ye dokun.${await aboutDrafts(poemIds)}`,
        unconfirmed: { exportedAt: data.exportedAt, poemIds },
      }
    }, 'Yedek alınamadı. Yeniden dene.')

  const confirmArrived = ({ exportedAt, poemIds }: NonNullable<Downloaded['unconfirmed']>) =>
    run(async () => {
      await repo.markBackedUp(exportedAt, poemIds)
      await load()
      return {
        text: "Yedek kaydedildi. Dosyayı telefonun dışında da bir yerde sakla, örneğin Google Drive'da.",
        finished: true,
      }
    }, 'Yedek alındığı kaydedilemedi. Yeniden yedek al.')

  const { unconfirmed, finished }: Partial<Downloaded> = result ?? {}

  return (
    <main class="screen backup-view">
      <header class="top-bar">
        <UpLink to={{ screen: 'list' }}>Şiirler</UpLink>
        {possible.length > 0 && (
          <button class="button" onClick={() => setChosen(new Set(all ? [] : possible))}>
            {all ? 'Hepsini çıkar' : 'Hepsini ekle'}
          </button>
        )}
      </header>
      <h1>Yedek al</h1>
      <p class="backup-hint">
        {possible.length ? 'Dosyaya girecek şiirleri ekle.' : 'Yedeklenecek versiyon yok. Önce bir şiirde versiyon al.'}
      </p>
      {/* Over the list and not at the foot: there a phone's own bar may cover them until one scrolls. */}
      {!result && possible.length > 0 && (
        <div class="backup-buttons">
          <button class="button" onClick={() => void goUp({ screen: 'list' })}>
            İptal
          </button>
          <button class="button primary" aria-disabled={!chosen.size || busy} onClick={() => chosen.size && void backUp()}>
            {chosen.size ? `${chosen.size} şiiri yedekle` : 'Şiir eklenmedi'}
          </button>
        </div>
      )}
      <JobResult result={result}>
        {unconfirmed && (
          <button class="button primary" onClick={() => void confirmArrived(unconfirmed)}>
            Dosya indi
          </button>
        )}
        <button class="button quiet" onClick={() => (finished ? void goUp({ screen: 'list' }) : dismiss())}>
          Kapat
        </button>
      </JobResult>
      <ul>
        {poems.map(({ poem, versionCount }) => {
          const title = shownTitle(poem.title)
          const added = chosen.has(poem.id)
          const missing = notBackedUp.get(poem.id)
          return (
            <li key={poem.id} data-testid="backup-item" class={added ? 'added' : undefined}>
              <div>
                <span class="poem-title">{title}</span>
                <span class="poem-facts">
                  <span>{versionCount ? `${versionCount} versiyon` : 'Versiyonu yok, yedeğe girmez'}</span>
                  {!!missing && <span>{missing === versionCount ? 'Yedeği yok' : `${missing} tanesi yedekte değil`}</span>}
                </span>
              </div>
              {versionCount > 0 && (
                <button class="button" aria-label={`${added ? 'Çıkar' : 'Ekle'}: ${title}`} onClick={() => toggle(poem.id)}>
                  {added ? 'Çıkar' : 'Ekle'}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </main>
  )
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
  link.download = `poemtrace-${data.poems.length}-yedek-${localStamp(data.exportedAt)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
  return link.download
}
