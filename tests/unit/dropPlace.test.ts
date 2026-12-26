import { expect, test } from 'vitest'
import { dropPlace, moveItem } from '../../src/ui/dropPlace'

test('dal, ötekinin yarısını geçince yer değiştirir', () => {
  const heights = [40, 100, 60]
  const at = (from: number, offset: number) => Object.values(dropPlace(heights, from, offset))
  expect(at(0, 0)).toEqual([0, 0])
  expect(at(0, 50)).toEqual([0, 0])
  expect(at(0, 51)).toEqual([1, 100])
  expect(at(0, 130)).toEqual([1, 100])
  expect(at(0, 131)).toEqual([2, 160])
  expect(at(0, 9999)).toEqual([2, 160])
  expect(at(0, -9999)).toEqual([0, 0])
  expect(at(2, -50)).toEqual([2, 0])
  expect(at(2, -51)).toEqual([1, -100])
  expect(at(2, -121)).toEqual([0, -140])
  expect(at(1, -21)).toEqual([0, -40])
  expect(at(1, 31)).toEqual([2, 60])
})

test('sıra taşınana göre dizilir', () => {
  expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
  expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c'])
})
