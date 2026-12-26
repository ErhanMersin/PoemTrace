import type { Version } from './types'

export type RowKind = 'root' | 'branch' | 'continuation'

export interface TreeRow {
  version: Version
  depth: number
  kind: RowKind
}

const oldestFirst = (a: Version, b: Version): number =>
  a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Versions of one poem as depth-first rows. Only a fork indents, so long chains stay put. */
export function buildRows(versions: Version[]): TreeRow[] {
  const childrenOf = new Map<string | null, Version[]>()
  for (const version of [...versions].sort(oldestFirst)) {
    const siblings = childrenOf.get(version.parentId)
    if (siblings) siblings.push(version)
    else childrenOf.set(version.parentId, [version])
  }

  // An explicit stack instead of recursion: a chain can be thousands of versions long.
  // Rows are pushed in reverse so that the oldest sibling is popped first.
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
