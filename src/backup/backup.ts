import { shownTitle } from '../domain/title'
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
 * same poem, no cycles.
 */
function isForest(poems: Poem[], versions: Version[]): boolean {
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
  return reached.length === versions.length && poems.every((poem) => rooted.has(poem.id))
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
  if (!isForest(poems, versions)) throw broken()
  return { app: 'poemtrace', schema: 1, exportedAt, poems, versions }
}

/**
 * The poems of a file as new ones, so that loading it changes nothing that is there. A poem whose name
 * is `taken` gets a number after it.
 */
export function copiesOf(
  { poems, versions }: Pick<BackupData, 'poems' | 'versions'>,
  taken: Iterable<string>,
): { poems: Poem[]; versions: Version[]; renamed: number } {
  const versionIds = new Map(versions.map(({ id }) => [id, crypto.randomUUID() as string]))
  const poemIds = new Map(poems.map(({ id }) => [id, crypto.randomUUID() as string]))
  const names = new Set([...taken].map((title) => shownTitle(title.trim())))
  let renamed = 0

  function freeTitle(title: string): string {
    const name = shownTitle(title.trim())
    if (!names.has(name)) return title
    renamed++
    for (let n = 1; ; n++) if (!names.has(`${name} (${n})`)) return `${name} (${n})`
  }

  const copies = poems.map((poem) => {
    const title = freeTitle(poem.title)
    names.add(shownTitle(title.trim()))
    return { ...poem, id: poemIds.get(poem.id)!, title }
  })
  return {
    poems: copies,
    renamed,
    versions: versions.map((version) => ({
      ...version,
      id: versionIds.get(version.id)!,
      poemId: poemIds.get(version.poemId)!,
      parentId: version.parentId === null ? null : versionIds.get(version.parentId)!,
    })),
  }
}
