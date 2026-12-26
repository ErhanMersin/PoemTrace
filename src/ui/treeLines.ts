import type { TreeRow } from '../domain/tree'

/** Which connecting lines a row draws besides the one to its own parent. */
export interface RowLines {
  /** Columns whose line runs on past this row, down to a later child of the version above there. */
  passing: number[]
  /** Whether a child follows, so that a line leaves this row downwards. */
  growsOn: boolean
}

/** A version's dot stands in the column of its depth; the lines to its children start there. */
export function treeLines(rows: TreeRow[]): RowLines[] {
  const lines: RowLines[] = []
  // Bottom up: a column is open while a branch further down still has to reach its parent above.
  const open = new Set<number>()
  for (let i = rows.length - 1; i >= 0; i--) {
    const { depth, kind } = rows[i]!
    const growsOn = open.delete(depth) || rows[i + 1]?.kind === 'continuation'
    lines.push({ passing: [...open].sort((a, b) => a - b), growsOn })
    if (kind === 'branch') open.add(depth - 1)
  }
  return lines.reverse()
}
