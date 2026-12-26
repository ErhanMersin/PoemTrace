import { useLayoutEffect, useRef } from 'preact/hooks'
import { buildRows } from '../domain/tree'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { goUp, href } from './router'
import { treeLines } from './treeLines'
import { UpLink } from './UpLink'
import { hasDraft, shownTitle, usePoem } from './usePoem'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
}

export function TreeView({ repo, autosave, poemId }: Props) {
  const { state, failed } = usePoem(repo, autosave, poemId)
  const empty = state?.versions.length === 0

  useLayoutEffect(() => {
    if (empty) void goUp({ screen: 'poem', poemId })
  }, [empty])

  if (failed) return <LoadFailed />
  return state && !empty ? <Tree state={state} autosave={autosave} /> : null
}

function Tree({ state, autosave }: { state: PoemState; autosave: Autosave }) {
  const { poem, versions, currentVersionId } = state
  const rows = buildRows(versions)
  const lines = treeLines(rows)
  const currentLabel = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => currentLabel.current?.scrollIntoView({ block: 'center', inline: 'nearest' }), [])

  return (
    <main class="screen tree-screen">
      <header class="top-bar">
        <UpLink to={{ screen: 'poem', poemId: poem.id }}>Şiir</UpLink>
      </header>
      <h1>{shownTitle(autosave.unsavedTitle(poem.id) ?? poem.title)}</h1>
      <ul class="tree">
        {rows.map(({ version, depth, kind }, i) => {
          const { passing, growsOn } = lines[i]!
          const current = version.id === currentVersionId
          const draft = hasDraft(state, autosave, version)
          return (
            <li key={version.id} aria-level={depth + 1} style={{ '--depth': depth }}>
              {passing.map((column) => (
                <span key={column} class="tree-line passing" style={{ '--depth': column }} />
              ))}
              {kind !== 'root' && <span class={`tree-line ${kind}`} />}
              {growsOn && <span class="tree-line grows-on" />}
              <a
                class="node"
                data-testid="tree-row"
                data-state={draft ? 'draft' : 'saved'}
                aria-current={current ? 'true' : undefined}
                href={href({ screen: 'version', poemId: poem.id, versionId: version.id })}
              >
                <span ref={current ? currentLabel : undefined} class="tree-label">
                  <span class="tree-name">{version.name}</span>
                  {(current || draft) && (
                    <span class="tree-marks">
                      {current && <span class="here-mark">Buradasın</span>}
                      {draft && <span class="draft-mark">Taslak var</span>}
                    </span>
                  )}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </main>
  )
}
