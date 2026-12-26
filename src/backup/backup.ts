import type { Poem, Rank, Version } from '../domain/types'

export interface BackupData {
  app: 'poemtrace'
  schema: 1
  exportedAt: number
  poems: Poem[]
  versions: Version[]
}

/** The message is shown to the user. */
export class BackupError extends Error {}

const notOurs = () => new BackupError('Bu dosya bir PoemTrace yedeği değil.')
const unreadable = () =>
  new BackupError('Bu dosya okunamadı: PoemTrace yedeği değil ya da eksik inmiş. Hiçbir şey değişmedi.')
const broken = () => new BackupError('Yedek dosyası bozuk, hiçbir şey yüklenmedi.')
const tooNew = () => new BackupError('Bu yedek uygulamanın daha yeni bir sürümüyle alınmış. Önce uygulamayı yenile.')

type Fields = Record<string, unknown>

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function list(value: unknown): Fields[] {
  if (!Array.isArray(value) || !value.every(isObject)) throw broken()
  return value
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw broken()
  return value
}

/** Not empty: drafts use '' for "no version". */
function id(value: unknown): string {
  const read = text(value)
  if (!read) throw broken()
  return read
}

function name(value: unknown): string {
  const read = text(value)
  if (!read.trim()) throw broken()
  return read
}

function time(value: unknown): number {
  if (!Number.isFinite(value)) throw broken()
  return value as number
}

const readPoem = (row: Fields): Poem => ({
  id: id(row.id),
  title: text(row.title),
  titleUpdatedAt: time(row.titleUpdatedAt),
  createdAt: time(row.createdAt),
})

/** Missing in older files and where the user never put the branches in order. */
function rank(value: unknown): Rank | undefined {
  if (value === undefined) return undefined
  if (!isObject(value)) throw broken()
  return { position: time(value.position), updatedAt: time(value.updatedAt) }
}

const readVersion = (row: Fields): Version => ({
  id: id(row.id),
  poemId: id(row.poemId),
  parentId: row.parentId === null ? null : id(row.parentId),
  name: name(row.name),
  nameUpdatedAt: time(row.nameUpdatedAt),
  text: text(row.text),
  createdAt: time(row.createdAt),
  ...(row.rank !== undefined && { rank: rank(row.rank) }),
})

/**
 * True if ids are unique and every poem's versions form one tree: a single root, parents within the
 * same poem, no cycles. A poem may be without versions only where `mayBeEmpty` says so.
 */
function isForest(poems: Poem[], versions: Version[], mayBeEmpty: (poemId: string) => boolean): boolean {
  const poemIds = new Set(poems.map((poem) => poem.id))
  const byId = new Map(versions.map((version) => [version.id, version]))
  if (poemIds.size !== poems.length || byId.size !== versions.length) return false

  const rooted = new Set<string>()
  const children = new Map<string, string[]>()
  const reached: string[] = []
  for (const { id, poemId, parentId } of versions) {
    if (!poemIds.has(poemId)) return false
    if (parentId === null) {
      if (rooted.has(poemId)) return false
      rooted.add(poemId)
      reached.push(id)
    } else {
      if (byId.get(parentId)?.poemId !== poemId) return false
      const siblings = children.get(parentId)
      if (siblings) siblings.push(id)
      else children.set(parentId, [id])
    }
  }
  // Walks down from the roots by growing the list it walks: a long chain cannot overflow the stack.
  for (let i = 0; i < reached.length; i++) {
    for (const child of children.get(reached[i]!) ?? []) reached.push(child)
  }
  // Whatever no root leads to is in a cycle.
  return reached.length === versions.length && poems.every((poem) => rooted.has(poem.id) || mayBeEmpty(poem.id))
}

/** Reads a backup file, keeping only known fields. Throws BackupError unless all of it is sound. */
export function parseBackup(json: string): BackupData {
  let file: unknown
  try {
    file = JSON.parse(json.replace(/^\uFEFF/, ''))
  } catch {
    throw unreadable()
  }
  if (!isObject(file) || file.app !== 'poemtrace') throw notOurs()
  if (typeof file.schema === 'number' && file.schema > 1) throw tooNew()
  if (file.schema !== 1) throw broken()

  const exportedAt = time(file.exportedAt)
  const poems = list(file.poems).map(readPoem)
  const versions = list(file.versions).map(readVersion)
  if (!isForest(poems, versions, () => false)) throw broken()
  return { app: 'poemtrace', schema: 1, exportedAt, poems, versions }
}

/**
 * Adds to the local rows what only `incoming` has. Of a row on both sides, only the title, name or
 * place among siblings can change, to the more recently set one; local rows that do not change are returned as the same objects.
 * Throws BackupError if `incoming` contradicts the local rows so that the result would not be a forest.
 */
export function mergeBackup(
  local: Pick<BackupData, 'poems' | 'versions'>,
  incoming: BackupData,
): { poems: Poem[]; versions: Version[]; addedPoems: number; addedVersions: number } {
  const poems = new Map(local.poems.map((poem) => [poem.id, poem]))
  for (const poem of incoming.poems) {
    const mine = poems.get(poem.id)
    if (!mine) poems.set(poem.id, poem)
    else if (poem.titleUpdatedAt > mine.titleUpdatedAt) {
      poems.set(poem.id, { ...mine, title: poem.title, titleUpdatedAt: poem.titleUpdatedAt })
    }
  }

  const versions = new Map(local.versions.map((version) => [version.id, version]))
  for (const version of incoming.versions) {
    const mine = versions.get(version.id)
    if (!mine) {
      versions.set(version.id, version)
      continue
    }
    const { name, nameUpdatedAt, rank } = version
    const renamed = nameUpdatedAt > mine.nameUpdatedAt
    const moved = rank !== undefined && rank.updatedAt > (mine.rank?.updatedAt ?? -Infinity)
    if (renamed || moved) versions.set(version.id, { ...mine, ...(renamed && { name, nameUpdatedAt }), ...(moved && { rank }) })
  }

  const merged = { poems: [...poems.values()], versions: [...versions.values()] }
  // A local poem may still be only a draft; one coming from a file must end up with a tree.
  const localPoems = new Set(local.poems.map((poem) => poem.id))
  if (!isForest(merged.poems, merged.versions, (poemId) => localPoems.has(poemId))) throw broken()
  return {
    ...merged,
    addedPoems: merged.poems.length - local.poems.length,
    addedVersions: merged.versions.length - local.versions.length,
  }
}
