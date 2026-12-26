import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { branchRows, buildRows } from '../domain/tree'
import type { Version } from '../domain/types'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { goUp, href } from './router'
import { screenChanged } from './secondTap'
import { treeLines } from './treeLines'
import { UpLink } from './UpLink'
import { useBranchDrag } from './useBranchDrag'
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
  const currentLabel = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [editing, setEditing] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const saving = useRef(false)
  const { moves, start, press, forget } = useBranchDrag(list)
  const rows = buildRows(inOrder(versions, Object.values(moves.orders)))
  const lines = treeLines(rows)
  /** The branch in hand, or just let go: its version and all that grew from it. */
  const [first, end] = moves.id ? branchRows(rows, moves.id) : [0, 0]
  const inHand = (i: number) => i >= first && i < end

  /** By parent, in order. Only where there are several is there an order to change. */
  const siblings = new Map<string | null, string[]>()
  for (const { version } of rows) {
    const ids = siblings.get(version.parentId)
    if (ids) ids.push(version.id)
    else siblings.set(version.parentId, [version.id])
  }
  const forked = [...siblings.values()].some((ids) => ids.length > 1)

  function close(stored: boolean) {
    forget(stored)
    setSaveFailed(false)
    setEditing(false)
    screenChanged()
  }

  async function finish() {
    if (saving.current) return
    saving.current = true
    try {
      const orders = Object.values(moves.orders)
      if (orders.length) {
        await autosave.orderBranches(orders)
        await reload()
      }
      close(true)
    } catch {
      setSaveFailed(true)
    } finally {
      saving.current = false
    }
  }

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
          {editing ? (
            <>
              <p>İşaretten tutup sürükle.</p>
              <button class="button" onClick={() => !saving.current && close(false)}>
                İptal
              </button>
              <button class="button primary" onClick={() => void finish()}>
                Bitti
              </button>
            </>
          ) : (
            <button
              class="button"
              onClick={() => {
                setEditing(true)
                screenChanged()
              }}
            >
              Düzenle
            </button>
          )}
        </div>
      )}
      {saveFailed && (
        <p class="failure" role="alert">
          Sıra kaydedilemedi. Yeniden dene.
        </p>
      )}
      <ul ref={list} class={`tree ${editing ? 'editing' : ''} ${moves.held ? 'holding' : ''}`}>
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
              class={inHand(i) ? (moves.held ? 'dragged' : 'dropped') : undefined}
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
                <button
                  class="tree-handle"
                  aria-label={`Taşı: ${version.name}`}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  onPointerDown={(event) => !saving.current && start(event, version, among, rows)}
                  onKeyDown={(event) => !saving.current && press(event, version, among)}
                  onContextMenu={(event) => event.preventDefault()}
                >
                  <svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path d="M5 8h14M5 12h14M5 16h14" />
                  </svg>
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </main>
  )
}

/** As if the versions of each list, all under one parent, were stored in this order. */
function inOrder(versions: Version[], orders: string[][]): Version[] {
  const places = new Map(orders.flatMap((ids) => ids.map((id, position) => [id, position] as const)))
  return versions.map((version) => {
    const position = places.get(version.id)
    return position === undefined ? version : { ...version, rank: { position, updatedAt: 0 } }
  })
}
