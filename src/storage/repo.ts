import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb'
import { mergeBackup, type BackupData } from '../backup/backup'
import { compareSiblings } from '../domain/tree'
import type { Draft, Poem, Version } from '../domain/types'

export interface PoemSummary {
  poem: Poem
  versionCount: number
  hasDraft: boolean
  lastActivityAt: number
}

export interface PoemState {
  poem: Poem
  versions: Version[]
  drafts: Draft[]
  currentVersionId: string | null
  /** Draft of the current version if there is one, else its text, else ''. */
  text: string
}

export interface Repo {
  /** Most recently worked on first. */
  listPoems(): Promise<PoemSummary[]>
  createPoem(title: string): Promise<Poem>
  renamePoem(id: string, title: string): Promise<void>
  deletePoem(id: string): Promise<void>
  getPoem(id: string): Promise<PoemState | undefined>
  saveDraft(poemId: string, baseVersionId: string | null, text: string): Promise<void>
  takeVersion(input: { poemId: string; parentId: string | null; name: string; text: string }): Promise<Version>
  /**
   * Makes a version under each parent, all of them or none. Drafts and the current version stay as
   * they are.
   */
  takeVersions(poemId: string, inputs: { parentId: string; name: string; text: string }[]): Promise<Version[]>
  renameVersion(id: string, name: string): Promise<void>
  /** Each list holds the versions under one parent in the order they are to have. All are stored, or none. */
  orderBranches(orders: string[][]): Promise<void>
  setCurrent(poemId: string, versionId: string): Promise<void>
  /** Poems without versions are left out. */
  exportData(): Promise<BackupData>
  /** Adds what the backup has and this device lacks (see mergeBackup); all of it or nothing. */
  importData(data: BackupData): Promise<{ addedPoems: number; addedVersions: number }>
  /** Versions made here since the last backup; all of them if there has never been one. */
  versionsSinceBackup(): Promise<number>
  /** `at` is the `exportedAt` of the backup the user now has. */
  markBackedUp(at: number): Promise<void>
}

/** What each key of the meta store holds. */
interface Meta {
  lastBackupAt: number
  /** Versions loaded from files since the last backup: they are in a file already. */
  importedVersionIds: string[]
}

interface Schema extends DBSchema {
  poems: { key: string; value: Poem }
  versions: { key: string; value: Version; indexes: { poemId: string } }
  /** Key is draftKey(): null is not a valid IndexedDB key, so it cannot come from the record. */
  drafts: { key: [string, string]; value: Draft; indexes: { poemId: string } }
  positions: { key: string; value: { poemId: string; currentVersionId: string } }
  /** Backup bookkeeping. */
  meta: { key: keyof Meta; value: Meta[keyof Meta] }
}

const draftKey = (poemId: string, baseVersionId: string | null): [string, string] => [poemId, baseVersionId ?? '']

const newest = (versions: Version[]): Version | undefined =>
  [...versions].sort((a, b) => b.createdAt - a.createdAt)[0]

function versionName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Versiyon adı boş olamaz')
  return trimmed
}

/**
 * Only the first version has no parent, so once a poem has any version nothing may start without one:
 * not a second root, nor a draft that no screen would show.
 */
async function assertNoVersions(
  versions: { index(name: 'poemId'): { count(poemId: string): Promise<number> } },
  poemId: string,
): Promise<void> {
  if (await versions.index('poemId').count(poemId)) throw new Error('Bu şiirin zaten bir ilk versiyonu var')
}

/**
 * Runs `work` in one transaction and resolves only once it has committed. If anything throws,
 * nothing is written. Inside `work`, await only requests of this transaction: awaiting anything
 * else lets the transaction commit early.
 */
async function transact<Stores extends StoreNames<Schema>[], Mode extends 'readonly' | 'readwrite', T>(
  db: IDBPDatabase<Schema>,
  stores: [...Stores],
  mode: Mode,
  work: (tx: IDBPTransaction<Schema, Stores, Mode>) => Promise<T>,
): Promise<T> {
  // 'strict': a committed text must survive the phone switching off right afterwards.
  const tx = db.transaction<Stores, Mode>(stores, mode, { durability: 'strict' })
  const done = tx.done
  done.catch(() => {}) // Observed below; this only stops an early abort counting as unhandled.
  try {
    const result = await work(tx)
    await done
    return result
  } catch (error) {
    try {
      tx.abort()
    } catch {
      // Already finished or aborted.
    }
    throw error
  }
}

async function readMeta<Key extends keyof Meta>(
  meta: { get(key: keyof Meta): Promise<Meta[keyof Meta] | undefined> },
  key: Key,
): Promise<Meta[Key] | undefined> {
  return (await meta.get(key)) as Meta[Key] | undefined
}

export async function openRepo(dbName = 'poemtrace'): Promise<Repo> {
  const db = await openDB<Schema>(dbName, 1, {
    upgrade(database) {
      database.createObjectStore('poems', { keyPath: 'id' })
      database.createObjectStore('versions', { keyPath: 'id' }).createIndex('poemId', 'poemId')
      database.createObjectStore('drafts').createIndex('poemId', 'poemId')
      database.createObjectStore('positions', { keyPath: 'poemId' })
      database.createObjectStore('meta')
    },
    // A later release wants to upgrade while this window is still open: get out of its way. Writes
    // made here afterwards fail, so they are reported and stay in the journal.
    blocking(_currentVersion, _blockedVersion, event) {
      ;(event.target as IDBDatabase).close()
    },
  })

  return {
    listPoems: () =>
      transact(db, ['poems', 'versions', 'drafts'], 'readonly', async (tx) => {
        const [poems, versions, drafts] = await Promise.all([
          tx.objectStore('poems').getAll(),
          tx.objectStore('versions').getAll(),
          tx.objectStore('drafts').getAll(),
        ])
        const summaries = new Map<string, PoemSummary>(
          poems.map((poem) => [
            poem.id,
            {
              poem,
              versionCount: 0,
              hasDraft: false,
              lastActivityAt: Math.max(poem.createdAt, poem.titleUpdatedAt),
            },
          ]),
        )
        for (const version of versions) {
          const summary = summaries.get(version.poemId)
          if (!summary) continue
          summary.versionCount++
          summary.lastActivityAt = Math.max(summary.lastActivityAt, version.createdAt)
        }
        for (const draft of drafts) {
          const summary = summaries.get(draft.poemId)
          if (!summary) continue
          summary.hasDraft = true
          summary.lastActivityAt = Math.max(summary.lastActivityAt, draft.updatedAt)
        }
        return [...summaries.values()].sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      }),

    async createPoem(title) {
      const now = Date.now()
      const poem: Poem = { id: crypto.randomUUID(), title: title.trim(), titleUpdatedAt: now, createdAt: now }
      await transact(db, ['poems'], 'readwrite', (tx) => tx.objectStore('poems').add(poem))
      return poem
    },

    renamePoem: (id, title) =>
      transact(db, ['poems'], 'readwrite', async (tx) => {
        const store = tx.objectStore('poems')
        const poem = await store.get(id)
        if (!poem) throw new Error('Şiir bulunamadı')
        await store.put({ ...poem, title: title.trim(), titleUpdatedAt: Date.now() })
      }),

    deletePoem: (id) =>
      transact(db, ['poems', 'versions', 'drafts', 'positions'], 'readwrite', async (tx) => {
        const versions = tx.objectStore('versions')
        const drafts = tx.objectStore('drafts')
        for (const key of await versions.index('poemId').getAllKeys(id)) await versions.delete(key)
        for (const key of await drafts.index('poemId').getAllKeys(id)) await drafts.delete(key)
        await tx.objectStore('positions').delete(id)
        await tx.objectStore('poems').delete(id)
      }),

    getPoem: (id) =>
      transact(db, ['poems', 'versions', 'drafts', 'positions'], 'readonly', async (tx) => {
        const [poem, versions, drafts, position] = await Promise.all([
          tx.objectStore('poems').get(id),
          tx.objectStore('versions').index('poemId').getAll(id),
          tx.objectStore('drafts').index('poemId').getAll(id),
          tx.objectStore('positions').get(id),
        ])
        if (!poem) return undefined
        const current = versions.find((v) => v.id === position?.currentVersionId) ?? newest(versions)
        const currentVersionId = current?.id ?? null
        const draft = drafts.find((d) => d.baseVersionId === currentVersionId)
        return { poem, versions, drafts, currentVersionId, text: draft?.text ?? current?.text ?? '' }
      }),

    saveDraft: (poemId, baseVersionId, text) =>
      transact(db, ['poems', 'versions', 'drafts'], 'readwrite', async (tx) => {
        if (!(await tx.objectStore('poems').get(poemId))) throw new Error('Şiir bulunamadı')
        let baseText = ''
        if (baseVersionId === null) {
          await assertNoVersions(tx.objectStore('versions'), poemId)
        } else {
          const base = await tx.objectStore('versions').get(baseVersionId)
          if (base?.poemId !== poemId) throw new Error('Versiyon bulunamadı')
          baseText = base.text
        }
        const drafts = tx.objectStore('drafts')
        const key = draftKey(poemId, baseVersionId)
        if (text === baseText) await drafts.delete(key)
        else await drafts.put({ poemId, baseVersionId, text, updatedAt: Date.now() }, key)
      }),

    takeVersion: ({ poemId, parentId, name, text }) =>
      transact(db, ['poems', 'versions', 'drafts', 'positions'], 'readwrite', async (tx) => {
        const versions = tx.objectStore('versions')
        const trimmed = versionName(name)
        if (!(await tx.objectStore('poems').get(poemId))) throw new Error('Şiir bulunamadı')
        let parentText = ''
        if (parentId === null) {
          await assertNoVersions(versions, poemId)
        } else {
          const parent = await versions.get(parentId)
          if (parent?.poemId !== poemId) throw new Error('Versiyon bulunamadı')
          parentText = parent.text
        }
        if (text === parentText) throw new Error('Metin değişmedi')

        const now = Date.now()
        const version: Version = {
          id: crypto.randomUUID(),
          poemId,
          parentId,
          name: trimmed,
          nameUpdatedAt: now,
          text,
          createdAt: now,
        }
        await versions.add(version)
        await tx.objectStore('drafts').delete(draftKey(poemId, parentId))
        await tx.objectStore('positions').put({ poemId, currentVersionId: version.id })
        return version
      }),

    takeVersions: (poemId, inputs) =>
      transact(db, ['poems', 'versions', 'positions'], 'readwrite', async (tx) => {
        const versions = tx.objectStore('versions')
        const positions = tx.objectStore('positions')
        if (!(await tx.objectStore('poems').get(poemId))) throw new Error('Şiir bulunamadı')
        const before = await versions.index('poemId').getAll(poemId)

        const now = Date.now()
        const made: Version[] = []
        for (const { parentId, name, text } of inputs) {
          const parent = before.find((v) => v.id === parentId)
          if (!parent) throw new Error('Versiyon bulunamadı')
          if (text === parent.text) throw new Error('Metin değişmedi')
          const version: Version = {
            id: crypto.randomUUID(),
            poemId,
            parentId,
            name: versionName(name),
            nameUpdatedAt: now,
            text,
            createdAt: now,
          }
          await versions.add(version)
          made.push(version)
        }

        // Without a position the newest version is shown, which would now be one of these.
        const shown = newest(before)
        if (shown && !(await positions.get(poemId))) await positions.add({ poemId, currentVersionId: shown.id })
        return made
      }),

    renameVersion: (id, name) =>
      transact(db, ['versions'], 'readwrite', async (tx) => {
        const trimmed = versionName(name)
        const store = tx.objectStore('versions')
        const version = await store.get(id)
        if (!version) throw new Error('Versiyon bulunamadı')
        await store.put({ ...version, name: trimmed, nameUpdatedAt: Date.now() })
      }),

    orderBranches: (orders) =>
      transact(db, ['versions'], 'readwrite', async (tx) => {
        const store = tx.objectStore('versions')
        const updatedAt = Date.now()
        for (const ids of orders) {
          const first = await store.get(ids[0]!)
          const siblings = (await store.index('poemId').getAll(first?.poemId ?? ''))
            .filter((v) => v.parentId === first!.parentId)
            .sort(compareSiblings)
          const byId = new Map(siblings.map((v) => [v.id, v]))
          const ordered = ids.map((id) => byId.get(id))
          if (!ordered.every((v) => v !== undefined)) throw new Error('Versiyon bulunamadı')
          const all = [...ordered, ...siblings.filter((v) => !ids.includes(v.id))]
          if (all.every((v, i) => v === siblings[i])) continue
          // All of them, so that a merge takes one device's whole order and not a mixture.
          for (const [position, version] of all.entries()) await store.put({ ...version, rank: { position, updatedAt } })
        }
      }),

    setCurrent: (poemId, versionId) =>
      transact(db, ['poems', 'versions', 'positions'], 'readwrite', async (tx) => {
        if (!(await tx.objectStore('poems').get(poemId))) throw new Error('Şiir bulunamadı')
        const version = await tx.objectStore('versions').get(versionId)
        if (version?.poemId !== poemId) throw new Error('Versiyon bulunamadı')
        await tx.objectStore('positions').put({ poemId, currentVersionId: versionId })
      }),

    exportData: () =>
      transact(db, ['poems', 'versions'], 'readonly', async (tx) => {
        // Taken before reading: a version this file misses cannot be older than this.
        const exportedAt = Date.now()
        const [poems, versions] = await Promise.all([
          tx.objectStore('poems').getAll(),
          tx.objectStore('versions').getAll(),
        ])
        const withVersions = new Set(versions.map((v) => v.poemId))
        return {
          app: 'poemtrace',
          schema: 1,
          exportedAt,
          poems: poems.filter((poem) => withVersions.has(poem.id)),
          versions,
        }
      }),

    importData: (data) =>
      transact(db, ['poems', 'versions', 'positions', 'meta'], 'readwrite', async (tx) => {
        const poemStore = tx.objectStore('poems')
        const versionStore = tx.objectStore('versions')
        const positions = tx.objectStore('positions')
        const meta = tx.objectStore('meta')
        const [poems, versions] = await Promise.all([poemStore.getAll(), versionStore.getAll()])
        const merged = mergeBackup({ poems, versions }, data)

        // Unchanged rows come back as the very objects read above, so only the others are written.
        const unchanged = new Set<Poem | Version>([...poems, ...versions])
        for (const poem of merged.poems) {
          if (!unchanged.has(poem)) await poemStore.put(poem)
        }
        const localIds = new Set(versions.map((v) => v.id))
        const added = merged.versions.filter((v) => !localIds.has(v.id))
        for (const version of merged.versions) {
          if (!unchanged.has(version)) await versionStore.put(version)
        }

        // Without a position the newest version is shown. Where a local poem is about to get newer
        // ones, pin what it shows now, so the text and draft on screen do not seem to vanish.
        for (const poemId of new Set(added.map((v) => v.poemId))) {
          const shown = newest(versions.filter((v) => v.poemId === poemId))
          if (shown && !(await positions.get(poemId))) await positions.add({ poemId, currentVersionId: shown.id })
        }

        if (added.length) {
          const imported = (await readMeta(meta, 'importedVersionIds')) ?? []
          await meta.put([...imported, ...added.map((v) => v.id)], 'importedVersionIds')
        }
        return { addedPoems: merged.addedPoems, addedVersions: merged.addedVersions }
      }),

    versionsSinceBackup: () =>
      transact(db, ['versions', 'meta'], 'readonly', async (tx) => {
        const meta = tx.objectStore('meta')
        const [versions, lastBackupAt, importedIds] = await Promise.all([
          tx.objectStore('versions').getAll(),
          readMeta(meta, 'lastBackupAt'),
          readMeta(meta, 'importedVersionIds'),
        ])
        const imported = new Set(importedIds)
        // `>=`: a version made in the same millisecond as the export may have missed the file.
        return versions.filter((v) => !imported.has(v.id) && v.createdAt >= (lastBackupAt ?? -Infinity)).length
      }),

    markBackedUp: (at) =>
      transact(db, ['meta'], 'readwrite', async (tx) => {
        const meta = tx.objectStore('meta')
        await meta.put(at, 'lastBackupAt')
        await meta.delete('importedVersionIds')
      }),
  }
}
