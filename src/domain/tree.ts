import type { Version } from './types'

export type RowKind = 'root' | 'branch' | 'continuation'

export interface TreeRow {
  version: Version
  depth: number
  kind: RowKind
}

const oldestFirst = (a: Version, b: Version): number =>
  a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** For versions with the same parent: as the user put them, then the ones made since, oldest first. */
export function compareSiblings(a: Version, b: Version): number {
  if (a.rank && b.rank) return a.rank.position - b.rank.position || oldestFirst(a, b)
  if (a.rank || b.rank) return a.rank ? -1 : 1
  return oldestFirst(a, b)
}

/** Versions of one poem as depth-first rows. Only a fork indents, so long chains stay put. */
export function buildRows(versions: Version[]): TreeRow[] {
  const childrenOf = new Map<string | null, Version[]>()
  for (const version of [...versions].sort(compareSiblings)) {
    const siblings = childrenOf.get(version.parentId)
    if (siblings) siblings.push(version)
    else childrenOf.set(version.parentId, [version])
  }

  // An explicit stack instead of recursion: a chain can be thousands of versions long.
  // Rows are pushed in reverse so that the first sibling is popped first.
  const stack: TreeRow[] = (childrenOf.get(null) ?? [])
    .map((version): TreeRow => ({ version, depth: 0, kind: 'root' }))
    .reverse()
  const rows: TreeRow[] = []
  let row: TreeRow | undefined
  while ((row = stack.pop())) {
    rows.push(row)
    const children = childrenOf.get(row.version.id) ?? []
    const forked = children.length > 1
    const depth = forked ? row.depth + 1 : row.depth
    const kind: RowKind = forked ? 'branch' : 'continuation'
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ version: children[i]!, depth, kind })
    }
  }
  return rows
}

/** The rows of a version and of all that grew from it, which follow it: [first, end). */
export function branchRows(rows: TreeRow[], id: string): [number, number] {
  const first = rows.findIndex(({ version }) => version.id === id)
  const branch = new Set([id])
  let end = first + 1
  for (; end < rows.length && branch.has(rows[end]!.version.parentId ?? ''); end++) branch.add(rows[end]!.version.id)
  return [first, end]
}

export interface Place {
  version: Version
  column: number
  lane: number
}

/**
 * The tree from left to right: every version one column after its parent. The first child stays in
 * its parent's lane, each other one starts a lane below everything that grew from those before it.
 */
export function buildLanes(versions: Version[]): Place[] {
  const placeOf = new Map<string, Place & { goesOn: boolean }>()
  let lastLane = 0
  return buildRows(versions).map(({ version }) => {
    const parent = version.parentId === null ? undefined : placeOf.get(version.parentId)
    const lane = !parent ? 0 : parent.goesOn ? ++lastLane : parent.lane
    if (parent) parent.goesOn = true
    const place = { version, column: parent ? parent.column + 1 : 0, lane }
    placeOf.set(version.id, { ...place, goesOn: false })
    return place
  })
}
