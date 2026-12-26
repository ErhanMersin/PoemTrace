import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { canTake, carryTargets, type CarryTarget } from '../domain/carry'
import { aroundChanges, diffLines } from '../domain/diff'
import type { Version } from '../domain/types'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { goUp } from './router'
import { screenChanged } from './secondTap'
import { TextLine } from './TextLine'
import { UpLink } from './UpLink'
import { hasDraft, usePoem } from './usePoem'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
  versionId: string
}

/** Makes the change of one version in others too, and takes their new versions at once. */
export function CarryView({ repo, autosave, poemId, versionId }: Props) {
  const { state, failed } = usePoem(repo, autosave, poemId)
  const source = state?.versions.find((v) => v.id === versionId)
  const parent = state?.versions.find((v) => v.id === source?.parentId)
  const nothingToCarry = state !== undefined && !parent

  useLayoutEffect(() => {
    if (nothingToCarry) void goUp({ screen: 'version', poemId, versionId })
  }, [nothingToCarry])

  if (failed) return <LoadFailed />
  return state && source && parent ? <Choice state={state} source={source} parent={parent} autosave={autosave} /> : null
}

function Choice({ state, source, parent, autosave }: { state: PoemState; source: Version; parent: Version; autosave: Autosave }) {
  const poemId = source.poemId
  const targets = useMemo(() => carryTargets(state.versions, source.id), [])
  const fitting = targets.filter(canTake)
  const others = targets.filter((target) => !canTake(target))
  const change = useMemo(() => diffLines(parent.text, source.text).filter((line) => line.type !== 'same'), [])

  const [chosen, setChosen] = useState(
    () => new Set(fitting.filter(({ isTip, carried }) => isTip && carried.sure).map(({ version }) => version.id)),
  )
  const [name, setName] = useState(source.name)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [made, setMade] = useState<Version[]>()
  const busy = useRef(false)
  const shown = useRef(true)
  const nameId = useId()
  const ready = chosen.size > 0 && name.trim() !== '' && !saving

  useEffect(
    () => () => {
      shown.current = false
    },
    [],
  )

  function choose(id: string, on: boolean) {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    setChosen(next)
  }

  async function take() {
    if (!ready || busy.current) return
    busy.current = true
    setSaving(true)
    setSaveFailed(false)
    try {
      const versions = await autosave.takeVersions(
        poemId,
        fitting
          .filter(({ version }) => chosen.has(version.id))
          .map(({ version, carried }) => ({
            parentId: version.id,
            name: `${version.name} · ${name.trim()}`,
            text: carried.text,
          })),
      )
      if (!shown.current) return
      screenChanged()
      setMade(versions)
    } catch {
      busy.current = false
      setSaving(false)
      setSaveFailed(true)
    }
  }

  if (made) return <Taken poemId={poemId} source={source} made={made} />

  return (
    <main class="screen preview carry">
      <header class="top-bar">
        <UpLink to={{ screen: 'version', poemId, versionId: source.id }}>Versiyon</UpLink>
        {fitting.length > 0 && (
          <button class="button primary" aria-disabled={!ready} onClick={take}>
            {chosen.size ? `${chosen.size} versiyon al` : 'Versiyon al'}
          </button>
        )}
      </header>
      {saveFailed && (
        <p class="failure" role="alert">
          Kaydedilemedi, hiçbir versiyon alınmadı. Yeniden dene.
        </p>
      )}
      <div class="preview-body">
        <h1>Başka versiyonlara uygula</h1>
        <section class="version-text carry-change" aria-label="Değişiklik">
          {change.map((line, i) => (
            <TextLine key={i} line={line} />
          ))}
        </section>
        {fitting.length > 0 ? (
          <>
            <div class="carry-name">
              <label for={nameId}>Değişikliğin adı</label>
              <input
                id={nameId}
                class="text-input"
                autocomplete="off"
                enterkeyhint="done"
                defaultValue={source.name}
                onInput={(event) => setName(event.currentTarget.value)}
              />
              <p>Yeni versiyonların adının sonuna eklenir.</p>
            </div>
            <ul class="carry-list" aria-label="Uygulanabilecek versiyonlar">
              {fitting.map((target) => (
                <Fitting
                  key={target.version.id}
                  target={target}
                  chosen={chosen.has(target.version.id)}
                  draft={hasDraft(state, autosave, target.version)}
                  onChoose={(on) => choose(target.version.id, on)}
                />
              ))}
            </ul>
          </>
        ) : (
          <p class="carry-none">Bu değişiklik başka hiçbir versiyona uymuyor.</p>
        )}
        {others.length > 0 && (
          <>
            <h2>Uygulanamayanlar</h2>
            <ul class="carry-list" aria-label="Uygulanamayanlar">
              {others.map((target) => (
                <li key={target.version.id} class="carry-misfit" data-testid="carry-misfit">
                  <span class="carry-version">{target.version.name}</span>
                  <span class="carry-note">{whyNot(target)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  )
}

interface FittingProps {
  target: CarryTarget
  chosen: boolean
  draft: boolean
  onChoose: (on: boolean) => void
}

function Fitting({ target: { version, carried, isTip }, chosen, draft, onChoose }: FittingProps) {
  const [whole, setWhole] = useState(false)
  const lines = useMemo(() => diffLines(version.text, carried.text), [])
  const excerpt = useMemo(() => aroundChanges(lines), [])
  const notes = [
    carried.fitted < carried.total && `${carried.total} değişiklikten ${carried.fitted} tanesi uyuyor.`,
    carried.fitted === carried.total && !carried.sure && 'Yerinden emin olunamadı, aşağıdan bak.',
    !isTip && 'Altında başka versiyon var, yeni dal açılır.',
    draft && 'Taslağı var. Taslak bu versiyonda kalır, yenisine girmez.',
  ].filter((note) => note !== false)
  return (
    <li data-testid="carry-target">
      <div class="carry-row">
        <label>
          <input type="checkbox" checked={chosen} onChange={(event) => onChoose(event.currentTarget.checked)} />
          <span>
            <span class="carry-version">{version.name}</span>
            {notes.map((note) => (
              <span key={note} class="carry-note">
                {note}
              </span>
            ))}
          </span>
        </label>
        {excerpt.includes(null) && (
          <button class="button quiet" aria-expanded={whole} onClick={() => setWhole(!whole)}>
            {whole ? 'Kısalt' : 'Tamamı'}
            <span class="visually-hidden">: {version.name}</span>
          </button>
        )}
      </div>
      <div class="version-text carry-result" data-testid="carry-result">
        {(whole ? lines : excerpt).map((line, i) =>
          line ? (
            <TextLine key={i} line={line} />
          ) : (
            <div key={i} class="text-line carry-gap">
              <span aria-hidden="true">⋯</span>
            </div>
          ),
        )}
      </div>
      {carried.leftOut.length > 0 && (
        <div class="carry-left-out" data-testid="carry-left-out">
          <p>Burada yeri bulunamadı, uygulanmayacak:</p>
          <div class="version-text">
            {carried.leftOut.map((line, i) => (
              <TextLine key={i} line={line} />
            ))}
          </div>
        </div>
      )}
    </li>
  )
}

function whyNot({ carried, taken }: CarryTarget): string {
  if (taken) return 'Bu hali zaten altında var.'
  switch (carried.misfit) {
    case 'present':
      return 'Bu değişiklik zaten var.'
    case 'ambiguous':
      return 'Yeri belli değil.'
    default:
      return 'Değişen yer burada yok.'
  }
}

function Taken({ poemId, source, made }: { poemId: string; source: Version; made: Version[] }) {
  const heading = useRef<HTMLHeadingElement>(null)
  // The button that had the focus is gone; from here a screen reader reads what came of it.
  useLayoutEffect(() => heading.current!.focus(), [])
  return (
    <main class="screen preview carry">
      <header class="top-bar">
        <UpLink to={{ screen: 'version', poemId, versionId: source.id }}>Versiyon</UpLink>
        <button class="button primary" onClick={() => void goUp({ screen: 'tree', poemId })}>
          Ağacı gör
        </button>
      </header>
      <div class="preview-body">
        <h1 ref={heading} tabIndex={-1}>
          {made.length} yeni versiyon alındı
        </h1>
        <ul class="carry-list">
          {made.map(({ id, name }) => (
            <li key={id} class="carry-misfit">
              <span class="node" data-state="saved">
                <span class="carry-version">{name}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
