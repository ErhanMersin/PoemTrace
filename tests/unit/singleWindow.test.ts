import { afterEach, expect, test, vi } from 'vitest'
import { holdAlone } from '../../src/ui/singleWindow'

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
