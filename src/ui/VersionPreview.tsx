import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { carryTargets } from '../domain/carry'
import { diffLines } from '../domain/diff'
import type { Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { NameDialog } from './NameDialog'
import { goUp, href } from './router'
import { TextLine } from './TextLine'
import { UpLink } from './UpLink'
import { hasDraft, usePoem } from './usePoem'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
  versionId: string
}

export function VersionPreview({ repo, autosave, poemId, versionId }: Props) {
  const { state, failed, reload } = usePoem(repo, autosave, poemId)
  const [renaming, setRenaming] = useState(false)
  const [goFailed, setGoFailed] = useState(false)
  const shown = useRef(true)
  const version = state?.versions.find((v) => v.id === versionId)
  const canCarry = useMemo(() => !!state && carryTargets(state.versions, versionId).length > 0, [state])
  const unknown = state !== undefined && !version

  useLayoutEffect(() => {
    if (unknown) void goUp({ screen: 'tree', poemId })
  }, [unknown])

  useEffect(
    () => () => {
      shown.current = false
    },
    [],
  )

  async function continueHere() {
    setGoFailed(false)
    try {
      await autosave.switchTo(poemId, versionId, () => shown.current)
    } catch {
      setGoFailed(true)
      return
    }
    // Whoever has left meanwhile, with the back button say, stays where they went.
    if (shown.current) void goUp({ screen: 'poem', poemId })
  }

  async function rename(name: string) {
    await repo.renameVersion(versionId, name)
    await reload()
    setRenaming(false)
  }

  if (failed) return <LoadFailed />
  if (!state || !version) return null

  const parent = state.versions.find((v) => v.id === version.parentId)

  return (
    <main class="screen preview">
      <header class="top-bar">
        <UpLink to={{ screen: 'tree', poemId }}>Ağaç</UpLink>
        <button class="button primary" onClick={continueHere}>
          Buradan devam et
        </button>
      </header>
      {goFailed && (
        <p class="failure" role="alert">
          Bu versiyona geçilemedi. Yeniden dene.
        </p>
      )}
      <div class="preview-body">
        <h1>{version.name}</h1>
        <div class="preview-facts">
          <button class="button" onClick={() => setRenaming(true)}>
            Adını değiştir
          </button>
          {canCarry && (
            <a class="button" href={href({ screen: 'carry', poemId, versionId })}>
              Başka versiyonlara da uygula
            </a>
          )}
          {hasDraft(state, autosave, version) && (
            <span class="node" data-state="draft">
              Taslak var
            </span>
          )}
        </div>
        <div class="version-text">
          {diffLines(parent?.text ?? null, version.text).map((line, i) => (
            <TextLine key={i} line={line} />
          ))}
        </div>
      </div>
      {renaming && (
        <NameDialog
          title="Adını değiştir"
          initialName={version.name}
          onSubmit={rename}
          onCancel={() => setRenaming(false)}
        />
      )}
    </main>
  )
}
