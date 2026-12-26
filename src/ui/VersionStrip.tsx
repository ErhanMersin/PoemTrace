import { useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { buildLanes, type Place } from '../domain/tree'
import type { Version } from '../domain/types'
import { LANE, STEP, useZoom } from './stripZoom'

/** How far down its lane a dot stands: there is an arrow over the current one. */
const DOT = 27
const BEND = 10
/** A tap this near to a dot means it, also where the tree is small. */
const NEAR_PX = 32

interface Props {
  versions: Version[]
  currentId: string
  isDraft: (version: Version) => boolean
  onGo: (versionId: string) => void
}

/** The tree from left to right, with the current version in the middle. A tap goes to a version. */
export function VersionStrip({ versions, currentId, isDraft, onGo }: Props) {
  const strip = useRef<HTMLElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const placed = useRef(false)
  const places = useMemo(() => buildLanes(versions), [versions])
  const lines = useMemo(() => drawLines(places), [places])
  const columns = Math.max(...places.map(({ column }) => column)) + 1
  const lanes = Math.max(...places.map(({ lane }) => lane)) + 1
  const current = places.find(({ version }) => version.id === currentId)
  // The on-screen keyboard leaves room for one lane only: it has to be the current one.
  const zoom = useZoom(strip, tree, () => centre('instant'))

  function centre(behavior: ScrollBehavior) {
    const element = strip.current!
    if (!current) return
    element.scrollTo({
      // The room at both ends is half the strip, so this is the middle.
      left: current.column * STEP * zoom.value(),
      top: (current.lane + 0.5) * LANE * zoom.value() - element.clientHeight / 2,
      behavior,
    })
  }

  useLayoutEffect(() => {
    const still = !placed.current || matchMedia('(prefers-reduced-motion: reduce)').matches
    placed.current = true
    centre(still ? 'instant' : 'smooth')
  }, [currentId])

  function goToNearest(event: MouseEvent) {
    if ((event.target as Element).closest('.strip-node')) return // It has its own click.
    const tapped = zoom.spotAt(event.clientX, event.clientY)
    const distance = ({ column, lane }: Place) =>
      Math.hypot((column - tapped.column) * STEP, (lane - tapped.lane) * LANE + DOT) * zoom.value()
    const nearest = places.reduce((a, b) => (distance(b) < distance(a) ? b : a))
    if (distance(nearest) <= NEAR_PX) onGo(nearest.version.id)
  }

  return (
    <nav
      ref={strip}
      class="strip"
      aria-label="Versiyonlar"
      data-alone={places.length === 1 ? '' : undefined}
      style={{ '--lanes': lanes }}
      onClick={goToNearest}
    >
      <div class="strip-room">
        <div ref={tree} class="strip-tree" style={{ '--columns': columns - 1 }}>
          <svg aria-hidden="true" viewBox={`0 0 ${Math.max(1, columns - 1) * STEP} ${lanes * LANE}`}>
            <path d={lines} />
          </svg>
          {places.map(({ version, column, lane }) => {
            const draft = isDraft(version)
            return (
              <button
                key={version.id}
                class="strip-node"
                data-testid="strip-node"
                data-state={draft ? 'draft' : 'saved'}
                aria-current={version.id === currentId ? 'true' : undefined}
                aria-label={draft ? `${version.name}, taslak var` : version.name}
                style={{ '--col': column, '--row': lane }}
                onClick={() => onGo(version.id)}
              >
                <span class="strip-name">{version.name}</span>
              </button>
            )
          })}
        </div>
      </div>
    </nav>
  )
}

function drawLines(places: Place[]): string {
  const byId = new Map(places.map((place) => [place.version.id, place]))
  return places
    .map(({ version, column, lane }) => {
      const parent = version.parentId === null ? undefined : byId.get(version.parentId)
      if (!parent) return ''
      const from = parent.column * STEP
      const start = parent.lane * LANE + DOT
      const y = lane * LANE + DOT
      const bend = lane === parent.lane ? '' : `V${y - BEND}Q${from} ${y} ${from + BEND} ${y}`
      return `M${from} ${start}${bend}H${column * STEP}`
    })
    .join('')
}
