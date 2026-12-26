import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { NameDialog } from './NameDialog'
import { href } from './router'
import { screenChanged } from './secondTap'
import { UpLink } from './UpLink'
import { hasDraft, usePoem } from './usePoem'
import { VersionStrip } from './VersionStrip'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
}

export function Editor({ repo, autosave, poemId }: Props) {
  const { state, failed } = usePoem(repo, autosave, poemId)
  if (failed) return <LoadFailed />
  return state ? <WritingScreen loaded={state} repo={repo} autosave={autosave} /> : null
}

/**
 * The fields own their text: it is given once, when they are made, and never written back.
 * Rewriting them while a phone keyboard is composing a word drops letters and moves the cursor.
 * Another version therefore gets a field of its own.
 */
function WritingScreen({ loaded, repo, autosave }: { loaded: PoemState; repo: Repo; autosave: Autosave }) {
  const poemId = loaded.poem.id
  const textOf = (state: PoemState) => autosave.unsavedText(poemId, state.currentVersionId) ?? state.text
  const versionOf = (state: PoemState) => state.versions.find((v) => v.id === state.currentVersionId)

  /** The poem as last read; what is typed since is not in it. */
  const [state, setState] = useState(loaded)
  const [title] = useState(() => autosave.unsavedTitle(poemId) ?? loaded.poem.title)
  const [opened, setOpened] = useState(() => ({ key: 0, text: textOf(loaded), scrollTop: 0 }))
  const current = versionOf(state)
  const [changed, setChanged] = useState(opened.text !== (current?.text ?? ''))
  const [naming, setNaming] = useState(false)
  const [going, setGoing] = useState(false)
  const [goFailed, setGoFailed] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  /** The version last asked for; an older request still under way is dropped. */
  const goal = useRef<string | undefined>(undefined)
  const shown = useRef(true)
  const versionCount = state.versions.length

  useEffect(
    () => () => {
      shown.current = false
    },
    [],
  )

  // The same part of the poem stays in view, so that two versions can be compared.
  useLayoutEffect(() => {
    field.current!.scrollTop = opened.scrollTop
  }, [opened.key])

  function textTyped(text: string) {
    autosave.saveText(poemId, current?.id ?? null, text)
    setChanged(text !== (current?.text ?? ''))
  }

  async function goTo(versionId: string) {
    if (versionId === (goal.current ?? current?.id)) return
    goal.current = versionId
    setGoing(true)
    setGoFailed(false)
    const wanted = () => shown.current && goal.current === versionId
    try {
      if (!(await autosave.switchTo(poemId, versionId, wanted))) return
      // Read again: what was typed since the screen opened is a draft by now.
      const found = await repo.getPoem(poemId)
      if (!found || !wanted()) return
      const text = textOf(found)
      screenChanged() // The tree moves, and another version is now under the finger.
      setState(found)
      const { scrollTop } = field.current!
      setOpened(({ key }) => ({ key: key + 1, text, scrollTop }))
      setChanged(text !== versionOf(found)?.text)
    } catch {
      if (wanted()) setGoFailed(true)
    }
    if (!wanted()) return
    goal.current = undefined
    setGoing(false)
  }
  const latestGoTo = useRef(goTo)
  latestGoTo.current = goTo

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
    setState({
      ...state,
      versions: [...state.versions, version],
      drafts: state.drafts.filter((draft) => draft.baseVersionId !== version.parentId),
      currentVersionId: version.id,
    })
    setChanged(element.value !== version.text)
    setNaming(false)
  }

  // Kept while typing: a tree of hundreds of versions is not to be gone through at every letter.
  const strip = useMemo(
    () =>
      current && (
        <VersionStrip
          versions={state.versions}
          currentId={current.id}
          isDraft={(version) => (version === current ? changed : hasDraft(state, autosave, version))}
          onGo={(versionId) => void latestGoTo.current(versionId)}
        />
      ),
    [state, changed],
  )
  const canTake = changed && !going

  return (
    <main class="screen editor">
      <header class="top-bar">
        <UpLink to={{ screen: 'list' }}>Şiirler</UpLink>
        {versionCount > 0 && (
          <a class="button" href={href({ screen: 'tree', poemId })}>
            Ağaç
          </a>
        )}
        {/* aria-disabled, not disabled: the button keeps the focus when the dialog closes. */}
        <button class="button primary" aria-disabled={!canTake} onClick={() => canTake && setNaming(true)}>
          Versiyon al
        </button>
      </header>
      {strip}
      {goFailed && (
        <p class="failure" role="alert">
          Bu versiyona geçilemedi. Yeniden dene.
        </p>
      )}
      <p class="node" data-state={changed ? 'draft' : current ? 'saved' : 'none'}>
        <span data-testid="current-version" aria-live="polite">{current?.name ?? 'Henüz versiyon yok'}</span>
      </p>
      <input
        class="title-field"
        aria-label="Başlık"
        placeholder="Başlık"
        autocomplete="off"
        defaultValue={title}
        onInput={(event) => autosave.saveTitle(poemId, event.currentTarget.value)}
      />
      <textarea
        key={opened.key}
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
