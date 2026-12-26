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
