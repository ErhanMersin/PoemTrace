import { afterEach, expect, test, vi } from 'vitest'
import type { Repo } from '../../src/storage/repo'
import { guardWrites, holdAlone } from '../../src/ui/singleWindow'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('kilit isteği reddedilirse uygulama kilitsiz sürer, sonradan bekleme ekranı gelmez', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', {
    locks: { request: async () => Promise.reject(new DOMException('Yasak', 'SecurityError')) },
  })
  const active = vi.fn()
  const blocked = vi.fn()
  holdAlone({ active, blocked })
  await vi.advanceTimersByTimeAsync(5_000)
  expect(active).toHaveBeenCalledTimes(1)
  expect(blocked).not.toHaveBeenCalled()
})

test('yerini kaptıran pencerede her yazma reddedilir, okuma sürer', async () => {
  const names = {
    write: [
      'createPoem', 'renamePoem', 'deletePoem', 'saveDraft', 'takeVersion', 'takeVersions', 'renameVersion', 'orderBranches', 'setCurrent',
      'importData', 'markBackedUp',
    ],
    read: ['listPoems', 'getPoem', 'exportData', 'versionsSinceBackup'],
  }
  const called: string[] = []
  const repo = Object.fromEntries(
    [...names.write, ...names.read].map((name) => [name, async () => void called.push(name)]),
  ) as unknown as Repo
  const guarded = guardWrites(repo, { held: false, confirm: async () => false }) as unknown as Record<
    string,
    () => Promise<void>
  >
  for (const name of names.write) await expect(guarded[name]!()).rejects.toThrow('başka bir pencerede')
  for (const name of names.read) await guarded[name]!()
  expect(called).toEqual(names.read)
})
