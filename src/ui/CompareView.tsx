import { useLayoutEffect } from 'preact/hooks'
import { diffLines } from '../domain/diff'
import type { Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { LoadFailed } from './LoadFailed'
import { goUp } from './router'
import { TextLine } from './TextLine'
import { UpLink } from './UpLink'
import { usePoem } from './usePoem'

interface Props {
  repo: Repo
  autosave: Autosave
  poemId: string
  fromId: string
  toId: string
}

/** What changed from one version to another, wherever the two stand in the tree. */
export function CompareView({ repo, autosave, poemId, fromId, toId }: Props) {
  const { state, failed } = usePoem(repo, autosave, poemId)
  const from = state?.versions.find((v) => v.id === fromId)
  const to = state?.versions.find((v) => v.id === toId)
  const unknown = state !== undefined && !(from && to)

  useLayoutEffect(() => {
    if (unknown) void goUp({ screen: 'tree', poemId })
  }, [unknown])

  if (failed) return <LoadFailed />
  if (!from || !to) return null

  return (
    <main class="screen preview">
      <header class="top-bar">
        <UpLink to={{ screen: 'tree', poemId }}>Ağaç</UpLink>
      </header>
      <div class="preview-body">
        <h1>Kıyaslama</h1>
        <div class="compared">
          <p class="removed" data-testid="compared">
            <span class="compared-side">
              <span aria-hidden="true">−</span> Önceki
            </span>{' '}
            <span class="compared-name">{from.name}</span>
          </p>
          <p class="added" data-testid="compared">
            <span class="compared-side">
              <span aria-hidden="true">+</span> Sonraki
            </span>{' '}
            <span class="compared-name">{to.name}</span>
          </p>
          {from.text === to.text && <p>Bu iki versiyonun metni aynı.</p>}
        </div>
        <div class="version-text">
          {diffLines(from.text, to.text).map((line, i) => (
            <TextLine key={i} line={line} />
          ))}
        </div>
      </div>
    </main>
  )
}
