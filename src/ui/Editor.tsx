import { useEffect, useRef, useState } from 'preact/hooks'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { NameDialog } from './NameDialog'
import { href } from './router'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
}

export function Editor({ repo, autosave, poemId }: Props) {
  const [state, setState] = useState<PoemState>()
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let shown = true
    async function load() {
      try {
        await autosave.settled()
        const found = await repo.getPoem(poemId)
        if (!shown) return
        if (found) setState(found)
        else location.replace(href({ screen: 'list' }))
      } catch {
        if (shown) setLoadFailed(true)
      }
    }
    void load()
    return () => {
      shown = false
    }
  }, [])

  if (loadFailed) return <LoadFailed />
  return state ? <WritingScreen state={state} autosave={autosave} /> : null
}

/**
 * The fields own their text: it is given once, when the screen opens, and never written back.
 * Rewriting them while a phone keyboard is composing a word drops letters and moves the cursor.
 */
function WritingScreen({ state, autosave }: { state: PoemState; autosave: Autosave }) {
  const poemId = state.poem.id
  const [opened] = useState(() => ({
    title: autosave.unsavedTitle(poemId) ?? state.poem.title,
    text: autosave.unsavedText(poemId, state.currentVersionId) ?? state.text,
  }))
  const [current, setCurrent] = useState(() => state.versions.find((v) => v.id === state.currentVersionId))
  const [versionCount, setVersionCount] = useState(state.versions.length)
  const [changed, setChanged] = useState(opened.text !== (current?.text ?? ''))
  const [naming, setNaming] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)

  function textTyped(text: string) {
    autosave.saveText(poemId, current?.id ?? null, text)
    setChanged(text !== (current?.text ?? ''))
  }

  async function takeVersion(name: string) {
    const element = field.current!
    const version = await autosave.takeVersion({
      poemId,
      parentId: current?.id ?? null,
      name,
      readText: () => element.value,
    })
    // The open dialog keeps the field still meanwhile; if a letter slipped in anyway, it belongs here.
    if (element.value !== version.text) autosave.saveText(poemId, version.id, element.value)
    setCurrent(version)
    setVersionCount(versionCount + 1)
    setChanged(element.value !== version.text)
    setNaming(false)
  }

  return (
    <main class="screen editor">
      <header class="top-bar">
        <a class="button quiet" href={href({ screen: 'list' })}>
          Şiirler
        </a>
        {/* aria-disabled, not disabled: the button keeps the focus when the dialog closes. */}
        <button class="button primary" aria-disabled={!changed} onClick={() => changed && setNaming(true)}>
          Versiyon al
        </button>
      </header>
      <p class="node" data-state={changed ? 'draft' : current ? 'saved' : 'none'}>
        <span data-testid="current-version">{current?.name ?? 'Henüz versiyon yok'}</span>
      </p>
      <input
        class="title-field"
        aria-label="Başlık"
        placeholder="Başlık"
        autocomplete="off"
        defaultValue={opened.title}
        onInput={(event) => autosave.saveTitle(poemId, event.currentTarget.value)}
      />
      <textarea
        ref={field}
        class="poem-field"
        aria-label="Şiirin"
        placeholder="Şiirin"
        autocomplete="off"
        spellcheck={false}
        defaultValue={opened.text}
        onInput={(event) => textTyped(event.currentTarget.value)}
      />
      {naming && (
        <NameDialog
          title="Versiyon al"
          initialName={versionCount ? `Versiyon ${versionCount + 1}` : 'Ana hal'}
          onSubmit={takeVersion}
          onCancel={() => setNaming(false)}
        />
      )}
    </main>
  )
}
