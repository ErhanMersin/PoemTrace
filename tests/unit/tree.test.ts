import { describe, expect, test } from 'vitest'
import { branchRows, buildLanes, buildRows } from '../../src/domain/tree'
import type { Version } from '../../src/domain/types'

const v = (id: string, parentId: string | null, createdAt: number): Version => ({
  id,
  poemId: 'siir',
  parentId,
  name: id,
  nameUpdatedAt: createdAt,
  text: id,
  createdAt,
})

const shape = (versions: Version[]) => buildRows(versions).map((r) => [r.version.id, r.depth, r.kind])

describe('buildRows', () => {
  test('tek devam aynı girintide, kardeşler bir içeride', () => {
    expect(
      shape([v('ana', null, 1), v('k1', 'ana', 2), v('k23', 'ana', 5), v('k1b', 'k1', 3), v('k1c', 'k1b', 4)]),
    ).toEqual([
      ['ana', 0, 'root'],
      ['k1', 1, 'branch'],
      ['k1b', 1, 'continuation'],
      ['k1c', 1, 'continuation'],
      ['k23', 1, 'branch'],
    ])
  })

  test('dalın içinden açılan dallar bir kat daha içeride', () => {
    expect(
      shape([v('ana', null, 1), v('k1', 'ana', 2), v('k23', 'ana', 3), v('k2', 'k1', 4), v('k3', 'k1', 5)]),
    ).toEqual([
      ['ana', 0, 'root'],
      ['k1', 1, 'branch'],
      ['k2', 2, 'branch'],
      ['k3', 2, 'branch'],
      ['k23', 1, 'branch'],
    ])
  })

  test('kardeşler giriş sırasından bağımsız olarak eskiden yeniye dizilir', () => {
    const rows = buildRows([v('c', 'ana', 3), v('b', 'ana', 2), v('ana', null, 1)])
    expect(rows.map((r) => r.version.id)).toEqual(['ana', 'b', 'c'])
  })

  test('aynı anda oluşan kardeşler kimliğe göre dizilir', () => {
    const rows = buildRows([v('y', 'ana', 2), v('x', 'ana', 2), v('ana', null, 1)])
    expect(rows.map((r) => r.version.id)).toEqual(['ana', 'x', 'y'])
  })

  test('çok uzun zincir yığını taşırmaz ve girinti artmaz', () => {
    const chain = Array.from({ length: 20000 }, (_, i) => v(`n${i}`, i === 0 ? null : `n${i - 1}`, i))
    const rows = buildRows(chain)
    expect(rows).toHaveLength(20000)
    expect(rows.at(-1)).toMatchObject({ version: { id: 'n19999' }, depth: 0, kind: 'continuation' })
  })

  test('boş liste boş ağaç verir', () => {
    expect(buildRows([])).toEqual([])
  })
})

describe('buildLanes', () => {
  const lanes = (versions: Version[]) => buildLanes(versions).map((p) => [p.version.id, p.column, p.lane])

  test('ilk alt versiyon aynı satırda sürer, sonraki öncekilerin hepsinin altına iner', () => {
    expect(
      lanes([
        v('ana', null, 1),
        v('b', 'ana', 5),
        v('a', 'ana', 2),
        v('a1', 'a', 3),
        v('a2', 'a', 4),
        v('a11', 'a1', 6),
        v('b1', 'b', 7),
        v('c', 'ana', 8),
      ]),
    ).toEqual([
      ['ana', 0, 0],
      ['a', 1, 0],
      ['a1', 2, 0],
      ['a11', 3, 0],
      ['a2', 2, 1],
      ['b', 1, 2],
      ['b1', 2, 2],
      ['c', 1, 3],
    ])
  })

  test('kullanıcının sırası alınma sırasından önce gelir, sonradan alınan sona', () => {
    const at = (version: Version, position: number) => ({ ...version, rank: { position, updatedAt: 9 } })
    const tree = [v('ana', null, 1), at(v('a', 'ana', 2), 1), v('a1', 'a', 3), at(v('b', 'ana', 4), 0), v('yeni', 'ana', 5)]
    expect(lanes(tree)).toEqual([
      ['ana', 0, 0],
      ['b', 1, 0],
      ['a', 1, 1],
      ['a1', 2, 1],
      ['yeni', 1, 2],
    ])
    expect(shape(tree).map(([id]) => id)).toEqual(['ana', 'b', 'a', 'a1', 'yeni'])
  })

  test('uzun zincir tek satırdır, versiyonsuz şiirde yer yoktur', () => {
    const chain = Array.from({ length: 5000 }, (_, i) => v(`${i}`, i ? `${i - 1}` : null, i))
    expect(buildLanes(chain).at(-1)).toMatchObject({ column: 4999, lane: 0 })
    expect(buildLanes([])).toEqual([])
  })
})

test('bir dalın satırları: kendisi ve ondan çıkan her şey', () => {
  const rows = buildRows([v('ana', null, 1), v('a', 'ana', 2), v('a1', 'a', 3), v('a2', 'a1', 4), v('a3', 'a1', 5), v('b', 'ana', 6)])
  expect(rows.map(({ version }) => version.id)).toEqual(['ana', 'a', 'a1', 'a2', 'a3', 'b'])
  expect(branchRows(rows, 'a')).toEqual([1, 5])
  expect(branchRows(rows, 'a2')).toEqual([3, 4])
  expect(branchRows(rows, 'b')).toEqual([5, 6])
  expect(branchRows(rows, 'ana')).toEqual([0, 6])
})
