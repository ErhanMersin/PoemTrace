import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { buildRows } from '../domain/tree'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { goUp, href } from './router'
import { screenChanged } from './secondTap'
import { treeLines } from './treeLines'
import { UpLink } from './UpLink'
import { hasDraft, shownTitle, usePoem } from './usePoem'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
}

export function TreeView({ repo, autosave, poemId }: Props) {
  const { state, failed, reload } = usePoem(repo, autosave, poemId)
  const empty = state?.versions.length === 0

  useLayoutEffect(() => {
    if (empty) void goUp({ screen: 'poem', poemId })
  }, [empty])

  if (failed) return <LoadFailed />
  return state && !empty ? <Tree state={state} autosave={autosave} reload={reload} /> : null
}

function Tree({ state, autosave, reload }: { state: PoemState; autosave: Autosave; reload: () => Promise<void> }) {
  const { poem, versions, currentVersionId } = state
  const rows = buildRows(versions)
  const lines = treeLines(rows)
  const currentLabel = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [editing, setEditing] = useState(false)
  const [moveFailed, setMoveFailed] = useState(false)
  const [moved, setMoved] = useState<{ id: string; by: -1 | 1 }>()

  /** By parent, in order. Only where there are several is there an order to change. */
  const siblings = new Map<string | null, string[]>()
  for (const { version } of rows) {
    const ids = siblings.get(version.parentId)
    if (ids) ids.push(version.id)
    else siblings.set(version.parentId, [version.id])
  }
  const forked = [...siblings.values()].some((ids) => ids.length > 1)

  async function move(id: string, by: -1 | 1) {
    setMoveFailed(false)
    try {
      await autosave.moveBranch(id, by)
    } catch {
      setMoveFailed(true)
      return
    }
    await reload()
    screenChanged() // Another branch's button may be under the finger now.
    setMoved({ id, by })
  }

  // The row went elsewhere: it stays in view, and the button pressed keeps the focus.
  useLayoutEffect(() => {
    if (!moved) return
    const row = list.current!.querySelector('.moved')
    row?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    row?.querySelectorAll<HTMLButtonElement>('.tree-moves button')[moved.by < 0 ? 0 : 1]?.focus({ preventScroll: true })
  }, [moved])

  useLayoutEffect(() => currentLabel.current?.scrollIntoView({ block: 'center', inline: 'nearest' }), [])

  return (
    <main class="screen tree-screen">
      <header class="top-bar">
        <UpLink to={{ screen: 'poem', poemId: poem.id }}>Şiir</UpLink>
      </header>
      <h1>{shownTitle(autosave.unsavedTitle(poem.id) ?? poem.title)}</h1>
      {/* Next to the tree and not in the top bar: it is the tree that it changes. */}
      {forked && (
        <div class="tree-tools">
          <button
            class={editing ? 'button primary' : 'button'}
            onClick={() => {
              setEditing(!editing)
              setMoved(undefined)
              setMoveFailed(false)
            }}
          >
            {editing ? 'Bitti' : 'Düzenle'}
          </button>
        </div>
      )}
      {moveFailed && (
        <p class="failure" role="alert">
          Sıra değiştirilemedi. Yeniden dene.
        </p>
      )}
      <ul ref={list} class={editing ? 'tree editing' : 'tree'}>
        {rows.map(({ version, depth, kind }, i) => {
          const { passing, growsOn } = lines[i]!
          const current = version.id === currentVersionId
          const draft = hasDraft(state, autosave, version)
          const among = siblings.get(version.parentId)!
          const node = {
            class: 'node',
            'data-testid': 'tree-row',
            'data-state': draft ? 'draft' : 'saved',
            'aria-current': current ? ('true' as const) : undefined,
          }
          const label = (
            <span ref={current ? currentLabel : undefined} class="tree-label">
              <span class="tree-name">{version.name}</span>
              {(current || draft) && (
                <span class="tree-marks">
                  {current && <span class="here-mark">Buradasın</span>}
                  {draft && <span class="draft-mark">Taslak var</span>}
                </span>
              )}
            </span>
          )
          return (
            <li
              key={version.id}
              class={moved?.id === version.id ? 'moved' : undefined}
              aria-level={depth + 1}
              style={{ '--depth': depth }}
            >
              {passing.map((column) => (
                <span key={column} class="tree-line passing" style={{ '--depth': column }} />
              ))}
              {kind !== 'root' && <span class={`tree-line ${kind}`} />}
              {growsOn && <span class="tree-line grows-on" />}
              {editing ? (
                <div {...node}>{label}</div>
              ) : (
                <a {...node} href={href({ screen: 'version', poemId: poem.id, versionId: version.id })}>
                  {label}
                </a>
              )}
              {editing && among.length > 1 && (
                <span class="tree-moves">
                  <MoveButton
                    label={`Yukarı taşı: ${version.name}`}
                    possible={among[0] !== version.id}
                    path="M12 19V5M6 11l6-6 6 6"
                    onMove={() => void move(version.id, -1)}
                  />
                  <MoveButton
                    label={`Aşağı taşı: ${version.name}`}
                    possible={among.at(-1) !== version.id}
                    path="M12 5v14M6 13l6 6 6-6"
                    onMove={() => void move(version.id, 1)}
                  />
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </main>
  )
}

interface MoveButtonProps {
  label: string
  possible: boolean
  path: string
  onMove: () => void
}

function MoveButton({ label, possible, path, onMove }: MoveButtonProps) {
  return (
    <button class="button" aria-label={label} aria-disabled={!possible} onClick={() => possible && onMove()}>
      <svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  )
}
