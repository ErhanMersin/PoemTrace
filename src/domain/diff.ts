import { diffArrays } from 'diff'

export interface DiffLine {
  type: 'same' | 'added' | 'removed'
  text: string
}

/** Line-by-line changes from the parent version. The root has no parent, so nothing is marked. */
export function diffLines(parentText: string | null, text: string): DiffLine[] {
  const lines = text.split('\n')
  if (parentText === null) return lines.map((line) => ({ type: 'same', text: line }))

  return diffArrays(parentText.split('\n'), lines).flatMap((change) => {
    const type: DiffLine['type'] = change.added ? 'added' : change.removed ? 'removed' : 'same'
    return change.value.map((line) => ({ type, text: line }))
  })
}

/**
 * Only the changes, each with the nearest line of text above and below to tell where it is. Null
 * stands for lines left out.
 */
export function aroundChanges(lines: DiffLine[]): (DiffLine | null)[] {
  const kept = new Set<number>()
  lines.forEach((line, i) => {
    if (line.type === 'same') return
    kept.add(i)
    for (const step of [-1, 1]) {
      for (let j = i + step; lines[j]?.type === 'same'; j += step) {
        kept.add(j)
        if (lines[j]!.text.trim()) break
      }
    }
  })
  return lines.flatMap((line, i) => (kept.has(i) ? [line] : i === 0 || kept.has(i - 1) ? [null] : []))
}
