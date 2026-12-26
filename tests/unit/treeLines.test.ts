import { expect, test } from 'vitest'
import { buildRows } from '../../src/domain/tree'
import type { Version } from '../../src/domain/types'
import { treeLines } from '../../src/ui/treeLines'

/** Each version as [id, parentId], oldest first; the result as [id, passing columns, grows on]. */
function lines(...versions: [string, string | null][]) {
  const rows = buildRows(
    versions.map(
      ([id, parentId], at): Version => ({
        id,
        poemId: 'siir',
        parentId,
        name: id,
        nameUpdatedAt: at,
        text: id,
        createdAt: at,
      }),
    ),
  )
  return treeLines(rows).map(({ passing, growsOn }, i) => [rows[i]!.version.id, passing, growsOn])
}

test('tek versiyondan çizgi çıkmaz', () => {
  expect(lines(['ana', null])).toEqual([['ana', [], false]])
})

test('zincirde her versiyon bir sonrakine iner, sonuncusunda biter', () => {
  expect(lines(['ana', null], ['b', 'ana'], ['c', 'b'])).toEqual([
    ['ana', [], true],
    ['b', [], true],
    ['c', [], false],
  ])
})

test('üst versiyonun çizgisi araya giren torunların yanından son çocuğa kadar iner', () => {
  expect(lines(['ana', null], ['k1', 'ana'], ['k2', 'k1'], ['k3', 'k1'], ['k23', 'ana'])).toEqual([
    ['ana', [], true],
    ['k1', [0], true],
    ['k2', [0, 1], false],
    ['k3', [0], false],
    ['k23', [], false],
  ])
})

test('son çocuğun altındakilerin yanından üst versiyonun çizgisi geçmez', () => {
  expect(lines(['ana', null], ['a', 'ana'], ['b', 'ana'], ['b1', 'b'], ['b2', 'b1'], ['b3', 'b1'])).toEqual([
    ['ana', [], true],
    ['a', [0], false],
    ['b', [], true],
    ['b1', [], true],
    ['b2', [1], false],
    ['b3', [], false],
  ])
})
