import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { openRepo, type Repo } from '../../src/storage/repo'
import { createAutosave } from '../../src/ui/autosave'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

async function setup() {
  const repo = await openRepo(crypto.randomUUID())
  const poem = await repo.createPoem('')
  const onFailing = vi.fn<(failing: boolean) => void>()
  const journal = memoryStorage()
  const reopen = () => createAutosave(repo, onFailing, journal)
  return { repo, poemId: poem.id, onFailing, journal, autosave: reopen(), reopen }
}

const failOnce = (repo: Repo, method: 'saveDraft' | 'renamePoem' | 'takeVersion') =>
  vi.spyOn(repo, method).mockRejectedValueOnce(new Error('disk dolu'))

test('arka arkaya yazılanlardan en yenisi kalır, aradakiler atlanır', async () => {
  const { repo, poemId, autosave } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft')
  for (const text of ['a', 'ab', 'abc', 'abcd']) autosave.saveText(poemId, null, text)
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('abcd')
  expect(saveDraft).toHaveBeenCalledTimes(1)
})

test('kayıt sürerken yazılan metin de kaydedilir', async () => {
  const { repo, poemId, autosave } = await setup()
  const saveDraft = repo.saveDraft
  vi.spyOn(repo, 'saveDraft').mockImplementationOnce(async (...args) => {
    autosave.saveText(poemId, null, 'ab')
    await saveDraft(...args)
  })
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('ab')
})

test('versiyon, bekleyen kayıtlardan sonra alınır ve ardında taslak kalmaz', async () => {
  const { repo, poemId, autosave } = await setup()
  autosave.saveText(poemId, null, 'a')
  autosave.saveText(poemId, null, 'ab')
  await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'ab' })
  await autosave.settled()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'ab', drafts: [], versions: [{ text: 'ab' }] })
})

test('kaydedilemeyen metin unutulmaz: bildirilir, okunabilir, sonraki kayıtta yeniden denenir', async () => {
  const { repo, poemId, onFailing, autosave } = await setup()
  failOnce(repo, 'saveDraft')
  autosave.saveText(poemId, null, 'a')
  await vi.waitFor(() => expect(onFailing).toHaveBeenLastCalledWith(true))
  expect(autosave.unsavedText(poemId, null)).toBe('a')

  autosave.saveTitle(poemId, 'Yağmur')
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
  expect(autosave.unsavedText(poemId, null)).toBeUndefined()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'a', poem: { title: 'Yağmur' } })
})

test('taslağı kaydedilemeyen metnin versiyonu alınınca eski taslak sonradan yazılmaz', async () => {
  const { repo, poemId, onFailing, autosave } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockRejectedValue(new Error('disk dolu'))
  autosave.saveText(poemId, null, 'a')
  const version = await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })
  saveDraft.mockRestore()
  autosave.saveText(poemId, version.id, 'ab')
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
  expect((await repo.getPoem(poemId))?.drafts).toMatchObject([{ baseVersionId: version.id, text: 'ab' }])
})

test('versiyon alınamazsa hata iletilir, sonraki kayıtlar sürer', async () => {
  const { repo, poemId, autosave } = await setup()
  failOnce(repo, 'takeVersion')
  autosave.saveText(poemId, null, 'a')
  await expect(autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })).rejects.toThrow('disk dolu')
  autosave.saveText(poemId, null, 'ab')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('ab')
})

test('silinen şiirin kaydedilemeyen metni uyarıyı açık tutmaz', async () => {
  const { repo, poemId, onFailing, autosave } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockRejectedValue(new Error('disk dolu'))
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(true)
  saveDraft.mockRestore()
  await autosave.deletePoem(poemId)
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
  expect(await repo.listPoems()).toEqual([])
})

test('kayıt bitmeden kapanan uygulama açılınca son yazılanı kaydeder', async () => {
  const { repo, poemId, autosave, reopen } = await setup()
  await autosave.settled()
  vi.spyOn(repo, 'saveDraft').mockReturnValueOnce(new Promise(() => {})) // Closed before it ends.
  autosave.saveText(poemId, null, 'son harfe kadar')
  autosave.saveTitle(poemId, 'Yağmur')

  const again = reopen()
  await again.settled()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'son harfe kadar', poem: { title: 'Yağmur' } })
})

test('kaydedilen metin yeniden açılınca bir daha yazılmaz', async () => {
  const { repo, poemId, autosave, reopen } = await setup()
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })
  const saveDraft = vi.spyOn(repo, 'saveDraft')
  await reopen().settled()
  expect(saveDraft).not.toHaveBeenCalled()
})

test('açılışta yeri kalmamış metin uyarıyı açık tutmaz, disk hatası tutar', async () => {
  const { repo, poemId, onFailing, autosave, reopen } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockRejectedValue(new DOMException('dolu', 'QuotaExceededError'))
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  await reopen().settled()
  expect(onFailing).toHaveBeenLastCalledWith(true)

  saveDraft.mockRestore()
  await repo.deletePoem(poemId)
  await reopen().settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
})

test('günlük yazılamasa da metin kaydedilir', async () => {
  const { repo, poemId, onFailing } = await setup()
  const broken = {
    ...memoryStorage(),
    setItem: () => {
      throw new DOMException('dolu', 'QuotaExceededError')
    },
  }
  const autosave = createAutosave(repo, onFailing, broken)
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('a')
})
