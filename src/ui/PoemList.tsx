import { useEffect, useRef, useState } from 'preact/hooks'
import type { Poem } from '../domain/types'
import type { PoemSummary, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { BackupPanel } from './BackupPanel'
import { Dialog } from './Dialog'
import { LoadFailed } from './LoadFailed'
import { href } from './router'
import { shownTitle } from './usePoem'

export function PoemList({ repo, autosave }: { repo: Repo; autosave: Autosave }) {
  /** Read together, so that the backup reminder does not come late and push the list down. */
  const [shown, setShown] = useState<{ poems: PoemSummary[]; newVersions: number }>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [createFailed, setCreateFailed] = useState(false)
  const [deleting, setDeleting] = useState<Poem>()
  const creating = useRef(false)
  const newPoemButton = useRef<HTMLButtonElement>(null)

  async function load() {
    try {
      await autosave.settled()
      const [poems, newVersions] = await Promise.all([
        repo.listPoems(),
        // Only the reminder depends on it; the list shows without.
        repo.versionsNotBackedUp().then(
          (counts) => [...counts.values()].reduce((a, b) => a + b, 0),
          () => 0,
        ),
      ])
      setShown({ poems, newVersions })
    } catch {
      setLoadFailed(true)
    }
  }
  useEffect(() => {
    void load()
    // A file chosen before the user left this screen may still be on its way; show what it brings.
    void autosave.runningImport()?.then(load)
  }, [])

  async function create() {
    if (creating.current) return
    creating.current = true
    try {
      const poem = await repo.createPoem('')
      location.hash = href({ screen: 'poem', poemId: poem.id })
    } catch {
      creating.current = false
      setCreateFailed(true)
    }
  }

  async function remove(poem: Poem) {
    await autosave.deletePoem(poem.id)
    setDeleting(undefined)
    await load()
    // The button that opened the dialog went with the poem.
    newPoemButton.current?.focus()
  }

  if (loadFailed) return <LoadFailed />
  if (!shown) return null
  const { poems, newVersions } = shown

  return (
    <main class="screen poem-list">
      <header class="top-bar">
        <h1>Şiirler</h1>
        <button ref={newPoemButton} class="button primary" onClick={create}>
          Yeni şiir
        </button>
      </header>
      {createFailed && (
        <p class="failure" role="alert">
          Kaydedilemedi. Yeniden dene.
        </p>
      )}
      <BackupPanel autosave={autosave} newVersions={newVersions} onChanged={load}>
        {poems.length === 0 && <p class="empty">Burada henüz şiir yok. Yazmaya başlamak için Yeni şiir düğmesine dokun.</p>}
        <ul>
          {poems.map(({ poem, versionCount, hasDraft }) => (
            <li key={poem.id} data-testid="poem-item">
              <a href={href({ screen: 'poem', poemId: poem.id })}>
                <span class="poem-title">{shownTitle(poem.title)}</span>
                <span class="poem-facts">
                  <span data-testid="version-count">{versionCount ? `${versionCount} versiyon` : 'Henüz versiyon yok'}</span>
                  {hasDraft && (
                    <span class="node" data-state="draft" data-testid="draft-mark">
                      Taslak var
                    </span>
                  )}
                </span>
              </a>
              <button class="button quiet" aria-label={`Sil: ${shownTitle(poem.title)}`} onClick={() => setDeleting(poem)}>
                Sil
              </button>
            </li>
          ))}
        </ul>
      </BackupPanel>
      {deleting && (
        <Dialog
          title={`“${shownTitle(deleting.title)}” silinsin mi?`}
          failure="Silinemedi. Yeniden dene."
          onSubmit={() => remove(deleting)}
          onCancel={() => setDeleting(undefined)}
        >
          {(submitting) => (
            <>
              <p>Bütün versiyonları ve taslakları da silinir. Bu geri alınamaz.</p>
              {/* "Vazgeç" is on the right, where the list has its "Sil": a double tap there must not delete. */}
              <div class="dialog-buttons">
                <button class="button danger" disabled={submitting}>
                  Sil
                </button>
                <button type="button" class="button" autofocus disabled={submitting} onClick={() => setDeleting(undefined)}>
                  Vazgeç
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </main>
  )
}
