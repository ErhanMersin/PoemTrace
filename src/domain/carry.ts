import { diffLines, type DiffLine } from './diff'
import { buildRows } from './tree'
import type { Version } from './types'

/** Lines taken out at a place of the parent text, and those put there instead. */
interface Change {
  at: number
  removed: string[]
  added: string[]
}

export type Misfit = 'missing' | 'ambiguous' | 'present'

export interface Carried {
  /** The target text with every change that found its place. */
  text: string
  fitted: number
  /** Changes the target does not have yet. */
  total: number
  /** Everything found its place, and none of it is a guess. */
  sure: boolean
  /** The changes that found no place. */
  leftOut: DiffLine[]
  /** Why nothing fits. */
  misfit?: Misfit
}

/** Phone keyboards leave spaces at the end of a line, which nobody sees. */
const key = (line: string): string => line.trimEnd()

const isBlank = (lines: string[]): boolean => lines.every((line) => !line)

function findChanges(parentText: string, text: string): Change[] {
  const changes: Change[] = []
  let at = 0
  let open: Change | undefined
  for (const line of diffLines(parentText, text)) {
    if (line.type === 'same') {
      open = undefined
      at++
      continue
    }
    if (!open) changes.push((open = { at, removed: [], added: [] }))
    if (line.type === 'added') open.added.push(line.text)
    else {
      open.removed.push(line.text)
      at++
    }
  }
  return changes
}

/** Neighbouring lines that each changed are looked for one by one: a target may have only some. */
function splitPairs(change: Change): Change[] {
  const { at, removed, added } = change
  if (removed.length !== added.length || [...removed, ...added].some((line) => !key(line))) return [change]
  return removed.map((line, i) => ({ at: at + i, removed: [line], added: [added[i]!] }))
}

/**
 * A new stanza can be read as "blank line, stanza" after the one above, or as "stanza, blank line"
 * before the one below. Always the first, or it would find no place at the end of a poem.
 */
function blankFirst(change: Change, parent: string[]): Change {
  let { at, added } = change
  if (change.removed.length || isBlank(added.map(key))) return change
  while (at > 0 && !key(added.at(-1)!) && !key(parent[at - 1]!)) {
    added = [parent[at - 1]!, ...added.slice(0, -1)]
    at--
  }
  return { ...change, at, added }
}

interface Side {
  /** The line next to it is the same. The edge of the poem counts as a blank line. */
  near: boolean
  /** How many lines with text are the same from there on, without a gap. */
  strength: number
}

function compareSide(parent: string[], from: number, target: string[], to: number, step: 1 | -1): Side {
  const near = (parent[from] ?? '') === (target[to] ?? '')
  let strength = 0
  for (let p = from, t = to; ; p += step, t += step) {
    const line = parent[p]
    if (line === undefined || line !== target[t]) break
    if (line) strength++
  }
  return { near, strength }
}

const holdsAt = (lines: string[], block: string[], at: number): boolean =>
  block.every((line, i) => lines[at + i] === line)

function placesOf(lines: string[], block: string[]): number[] {
  const places: number[] = []
  for (let at = 0; at + block.length <= lines.length; at++) if (holdsAt(lines, block, at)) places.push(at)
  return places
}

interface Edit {
  from: number
  to: number
  added: string[]
}

type Found = { edit: Edit; sure: boolean } | Misfit

/**
 * Finds the places by the text of the lines and their neighbours, never by line number: the same
 * line stands elsewhere where the stanzas above it are of another length.
 */
function locate(change: Change, alike: Change[], parent: string[], target: string[]): Found {
  const removed = change.removed.map(key)
  const added = change.added.map(key)
  const size = removed.length

  const around = (p: number, t: number) => {
    const above = compareSide(parent, p - 1, target, t - 1, -1)
    const below = compareSide(parent, p + size, target, t + size, 1)
    return { above, below, strength: above.strength + below.strength }
  }
  const between = (p: number, t: number): boolean => {
    const { above, below, strength } = around(p, t)
    return above.near && below.near && strength > 0
  }
  const place = (t: number, sure: boolean): Found => ({ edit: { from: t, to: t + size, added: change.added }, sure })

  // A line with text is found by itself; a gap or a blank line only by what is around it.
  const byItself = !isBlank(removed)
  const everywhere = (lines: string[]) => placesOf(lines, removed)
  const inParent = byItself
    ? everywhere(parent)
    : everywhere(parent).filter((p) => {
        const above = compareSide(parent, change.at - 1, parent, p - 1, -1)
        const below = compareSide(parent, change.at + size, parent, p + size, 1)
        return above.near && below.near && above.strength + below.strength > 0
      })

  const news = trimBlank(added)
  if (!size && news.length && placesOf(target, news).length > placesOf(parent, news).length) return 'present'

  /** Whether no other place in the parent resembles this one as much. */
  const isBestFor = (t: number): boolean => {
    const own = around(change.at, t).strength
    return inParent.every((p) => p === change.at || around(p, t).strength < own)
  }

  const candidates = byItself ? everywhere(target) : everywhere(target).filter((t) => between(change.at, t))
  if (!candidates.length && !size) {
    const beside = everywhere(target).filter((t) => {
      const { above, below } = around(change.at, t)
      return (above.near && above.strength > 0) || (below.near && below.strength > 0)
    })
    if (!beside.length) return 'missing'
    return beside.length === 1 && isBestFor(beside[0]!) ? place(beside[0]!, false) : 'ambiguous'
  }
  if (!candidates.length) return news.length && placesOf(target, news).length ? 'present' : 'missing'

  // Every place it had in the parent changed alike, so it does not matter which one is which.
  if (inParent.every((p) => alike.some(({ at }) => at === p)) && candidates.length <= inParent.length) {
    const own = candidates[inParent.indexOf(change.at)]
    return own === undefined ? 'missing' : place(own, true)
  }

  const ranked = candidates
    .map((t) => ({ t, strength: around(change.at, t).strength }))
    .sort((a, b) => b.strength - a.strength)
  const [best, second] = ranked
  if (!best!.strength || best!.strength === second?.strength || !isBestFor(best!.t)) return 'ambiguous'
  return place(best!.t, !second?.strength || between(change.at, best!.t))
}

function trimBlank(lines: string[]): string[] {
  const first = lines.findIndex((line) => line)
  return first < 0 ? [] : lines.slice(first, lines.findLastIndex((line) => line) + 1)
}

/** Makes in `targetText` the changes that led from `parentText` to `text`. */
export function carryChanges(parentText: string, text: string, targetText: string): Carried {
  const parentLines = parentText.split('\n')
  const targetLines = targetText.split('\n')
  const parent = parentLines.map(key)
  const target = targetLines.map(key)
  const changes = findChanges(parentText, text)
    .flatMap(splitPairs)
    .map((change) => blankFirst(change, parentLines))
  const signature = ({ removed, added }: Change) => JSON.stringify([removed.map(key), added.map(key)])

  const edits: Edit[] = []
  const leftOut: DiffLine[] = []
  const misfits = new Set<Misfit>()
  let total = 0
  let sure = true
  for (const change of changes) {
    const alike = changes.filter((other) => signature(other) === signature(change))
    let found = locate(change, alike, parent, target)
    if (typeof found === 'object') {
      const { from, to } = found.edit
      if (edits.some((edit) => edit.from < to && from < edit.to)) found = 'ambiguous'
    }
    if (found !== 'present') total++
    if (typeof found === 'object') {
      edits.push(found.edit)
      sure &&= found.sure
    } else {
      misfits.add(found)
      sure &&= found === 'present'
      if (found === 'present') continue
      for (const line of change.removed) leftOut.push({ type: 'removed', text: line })
      for (const line of change.added) leftOut.push({ type: 'added', text: line })
    }
  }

  const result = [...targetLines]
  // From the end, so that the places before stay right; at one place the later one goes in first.
  const lastFirst = edits
    .map((edit, i) => ({ edit, i }))
    .sort((a, b) => b.edit.from - a.edit.from || size(b.edit) - size(a.edit) || b.i - a.i)
  for (const { edit } of lastFirst) result.splice(edit.from, edit.to - edit.from, ...edit.added)

  const fitted = edits.length
  const misfit = (['ambiguous', 'missing', 'present'] as const).find((reason) => misfits.has(reason))
  return { text: result.join('\n'), fitted, total, sure: sure && fitted > 0, leftOut, ...(!fitted && misfit && { misfit }) }
}

const size = (edit: Edit): number => edit.to - edit.from

export interface CarryTarget {
  version: Version
  carried: Carried
  /** Nothing grew from it yet, so its new version makes no extra branch. */
  isTip: boolean
  /** A version with the very text that would come out grew from it already. */
  taken: boolean
}

export const canTake = ({ carried, taken }: CarryTarget): boolean => carried.fitted > 0 && !taken

/**
 * The other versions a version's change could go to, in the order of the tree. Its parent is left
 * out, which would only give the same text again, and so are the versions that grew from it.
 */
export function carryTargets(versions: Version[], sourceId: string): CarryTarget[] {
  const source = versions.find((v) => v.id === sourceId)
  const parent = versions.find((v) => v.id === source?.parentId)
  if (!source || !parent) return []

  const rows = buildRows(versions).map((row) => row.version)
  const carrying = new Set([source.id])
  // Parents come first in the rows.
  for (const version of rows) if (version.parentId !== null && carrying.has(version.parentId)) carrying.add(version.id)

  const childTexts = new Map<string, Set<string>>()
  for (const { parentId, text } of versions) {
    if (parentId === null) continue
    const texts = childTexts.get(parentId)
    if (texts) texts.add(text)
    else childTexts.set(parentId, new Set([text]))
  }

  return rows
    .filter((version) => version !== parent && !carrying.has(version.id))
    .map((version) => {
      const carried = carryChanges(parent.text, source.text, version.text)
      const texts = childTexts.get(version.id)
      return { version, carried, isTip: !texts, taken: carried.fitted > 0 && !!texts?.has(carried.text) }
    })
}
