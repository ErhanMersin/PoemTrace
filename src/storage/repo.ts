import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb'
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
  renameVersion(id: string, name: string): Promise<void>
  setCurrent(poemId: string, versionId: string): Promise<void>
}

interface Schema extends DBSchema {
  poems: { key: string; value: Poem }
  versions: { key: string; value: Version; indexes: { poemId: string } }
  /** Key is draftKey(): null is not a valid IndexedDB key, so it cannot come from the record. */
  drafts: { key: [string, string]; value: Draft; indexes: { poemId: string } }
  positions: { key: string; value: { poemId: string; currentVersionId: string } }
  /** For backup bookkeeping; created now so that adding it needs no schema upgrade. */
  meta: { key: string; value: unknown }
}

const draftKey = (poemId: string, baseVersionId: string | null): [string, string] => [poemId, baseVersionId ?? '']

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

export async function openRepo(dbName = 'poemtrace'): Promise<Repo> {
  const db = await openDB<Schema>(dbName, 1, {
    upgrade(database) {
      database.createObjectStore('poems', { keyPath: 'id' })
      database.createObjectStore('versions', { keyPath: 'id' }).createIndex('poemId', 'poemId')
      database.createObjectStore('drafts').createIndex('poemId', 'poemId')
      database.createObjectStore('positions', { keyPath: 'poemId' })
      database.createObjectStore('meta')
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
        const current =
          versions.find((v) => v.id === position?.currentVersionId) ??
          [...versions].sort((a, b) => b.createdAt - a.createdAt)[0]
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

    renameVersion: (id, name) =>
      transact(db, ['versions'], 'readwrite', async (tx) => {
        const trimmed = versionName(name)
        const store = tx.objectStore('versions')
        const version = await store.get(id)
        if (!version) throw new Error('Versiyon bulunamadı')
        await store.put({ ...version, name: trimmed, nameUpdatedAt: Date.now() })
      }),

    setCurrent: (poemId, versionId) =>
      transact(db, ['poems', 'versions', 'positions'], 'readwrite', async (tx) => {
        if (!(await tx.objectStore('poems').get(poemId))) throw new Error('Şiir bulunamadı')
        const version = await tx.objectStore('versions').get(versionId)
        if (version?.poemId !== poemId) throw new Error('Versiyon bulunamadı')
        await tx.objectStore('positions').put({ poemId, currentVersionId: versionId })
      }),
  }
}
