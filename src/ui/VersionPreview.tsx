import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { diffLines, type DiffLine } from '../domain/diff'
import type { Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { NameDialog } from './NameDialog'
import { goUp } from './router'
import { UpLink } from './UpLink'
import { hasDraft, usePoem } from './usePoem'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
  versionId: string
}

const MARKS = {
  added: { sign: '+', spoken: 'Eklenen satır: ' },
  removed: { sign: '−', spoken: 'Çıkan satır: ' },
}

export function VersionPreview({ repo, autosave, poemId, versionId }: Props) {
  const { state, failed, reload } = usePoem(repo, autosave, poemId)
  const [renaming, setRenaming] = useState(false)
  const [goFailed, setGoFailed] = useState(false)
  const shown = useRef(true)
  const version = state?.versions.find((v) => v.id === versionId)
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

/**
 * Copied text is the version's own, for pasting into another: a `div` per line gives one line break
 * each, the `br` keeps an empty line, and what is not the version's cannot be selected (styles.css).
 */
function TextLine({ line: { type, text } }: { line: DiffLine }) {
  const mark = type === 'same' ? undefined : MARKS[type]
  return (
    <div class={`text-line ${type}`} data-testid="text-line">
      {mark && (
        <>
          <span class="sign" aria-hidden="true">
            {mark.sign}
          </span>
          <span class="visually-hidden">{mark.spoken}</span>
        </>
      )}
      <span data-diff={type}>{text}</span>
      {!text && <br />}
    </div>
  )
}
