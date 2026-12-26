import { useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { buildLanes, type Place } from '../domain/tree'
import type { Version } from '../domain/types'

/** From one version to the next, and from one branch to the one below. Also the size of a target. */
const STEP = 48
const LANE = 44
/** How far down its lane a dot stands: there is an arrow over the current one. */
const DOT = 27
const BEND = 10

interface Props {
  versions: Version[]
  currentId: string
  isDraft: (version: Version) => boolean
  onGo: (versionId: string) => void
}

/** The tree from left to right, with the current version in the middle. A tap goes to a version. */
export function VersionStrip({ versions, currentId, isDraft, onGo }: Props) {
  const strip = useRef<HTMLElement>(null)
  const placed = useRef(false)
  const places = useMemo(() => buildLanes(versions), [versions])
  const lines = useMemo(() => drawLines(places), [places])
  const columns = Math.max(...places.map(({ column }) => column)) + 1
  const lanes = Math.max(...places.map(({ lane }) => lane)) + 1
  const current = places.find(({ version }) => version.id === currentId)

  function centre(behavior: ScrollBehavior) {
    const element = strip.current!
    if (!current) return
    element.scrollTo({
      // The room at both ends is half the strip, so this is the middle.
      left: current.column * STEP,
      top: (current.lane + 0.5) * LANE - element.clientHeight / 2,
      behavior,
    })
  }

  useLayoutEffect(() => {
    const still = !placed.current || matchMedia('(prefers-reduced-motion: reduce)').matches
    placed.current = true
    centre(still ? 'instant' : 'smooth')
  }, [currentId])

  // The on-screen keyboard leaves room for one lane only: it has to be this one.
  useLayoutEffect(() => {
    let height = strip.current!.clientHeight
    const observer = new ResizeObserver(() => {
      if (strip.current!.clientHeight === height) return
      height = strip.current!.clientHeight
      centre('instant')
    })
    observer.observe(strip.current!)
    return () => observer.disconnect()
  }, [current])

  return (
    <nav ref={strip} class="strip" aria-label="Versiyonlar" style={{ '--lanes': lanes, '--lane': `${LANE}px` }}>
      <div class="strip-room">
        <div class="strip-tree" style={{ width: `${(columns - 1) * STEP}px`, height: `${lanes * LANE}px` }}>
          <svg aria-hidden="true">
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
                style={{ left: `${(column - 0.5) * STEP}px`, top: `${lane * LANE}px`, width: `${STEP}px`, height: `${LANE}px` }}
                onClick={() => onGo(version.id)}
              />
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
