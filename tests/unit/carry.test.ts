import { describe, expect, test } from 'vitest'
import { canTake, carryChanges, carryTargets } from '../../src/domain/carry'
import type { Version } from '../../src/domain/types'

/** Lines are written with "/" between them. */
const lines = (text: string) => text.split('/').join('\n')
const carry = (parent: string, text: string, target: string) => {
  const carried = carryChanges(lines(parent), lines(text), lines(target))
  return { ...carried, text: carried.text.split('\n').join('/') }
}

describe('carryChanges', () => {
  test('değişen dize satır numarası başka olsa da bulunur', () => {
    expect(carry('a/gece/b', 'a/akşam/b', 'x/y/z/a/gece/c')).toEqual({
      text: 'x/y/z/a/akşam/c',
      fitted: 1,
      total: 1,
      sure: true,
      leftOut: [],
    })
  })

  test('komşuları başka olan tek dize de bulunur', () => {
    expect(carry('a/gece/b', 'a/akşam/b', 'p/gece/q')).toMatchObject({ text: 'p/akşam/q', sure: true })
  })

  test('bir virgül farkı başka dizedir, satır sonundaki boşluk değildir', () => {
    expect(carry('gece indi', 'akşam indi', 'gece, indi')).toEqual({
      text: 'gece, indi',
      fitted: 0,
      total: 1,
      sure: false,
      leftOut: [
        { type: 'removed', text: 'gece indi' },
        { type: 'added', text: 'akşam indi' },
      ],
      misfit: 'missing',
    })
    expect(carry('a/gece/b', 'a/akşam/b', 'a /gece  /c')).toMatchObject({ text: 'a /akşam/c', sure: true })
  })

  test('silinen dize çıkar', () => {
    expect(carry('a/b/c', 'a/c', 'x/a/b/d')).toMatchObject({ text: 'x/a/d', sure: true })
  })

  test('eklenen dize iki komşusunun arasına girer', () => {
    expect(carry('a/b/c', 'a/yeni/b/c', 'x/a/b/d')).toMatchObject({ text: 'x/a/yeni/b/d', sure: true })
  })

  test('kıta sonuna eklenen dize, sonraki kıta başka da olsa oraya girer', () => {
    expect(carry('a/b//c', 'a/b/yeni//c', 'a/b//başka')).toMatchObject({ text: 'a/b/yeni//başka', sure: true })
    expect(carry('a/b', 'a/b/yeni', 'a/b//başka')).toMatchObject({ text: 'a/b/yeni//başka', sure: true })
    expect(carry('a/b//c', 'a/b/yeni//c', 'a/b')).toMatchObject({ text: 'a/b/yeni', sure: true })
  })

  test('yalnızca bir komşusu varsa yanına girer ama emin olunmaz', () => {
    expect(carry('a/b/c', 'a/yeni/b/c', 'a/q/c')).toMatchObject({ text: 'a/yeni/q/c', fitted: 1, sure: false })
    expect(carry('a/b/c', 'a/yeni/b/c', 'q/b/c')).toMatchObject({ text: 'q/yeni/b/c', fitted: 1, sure: false })
  })

  test('komşuları ayrılmışsa yeri belli değildir, hiç yoksa bulunmaz', () => {
    expect(carry('a/b', 'a/yeni/b', 'a/q/b')).toMatchObject({ text: 'a/q/b', misfit: 'ambiguous' })
    expect(carry('a/b', 'a/yeni/b', 'p/q')).toMatchObject({ text: 'p/q', misfit: 'missing' })
  })

  test('araya eklenen kıta, altındaki kıta başka da olsa üsttekinden sonra gelir', () => {
    expect(carry('a//b', 'a//yeni/kıta//b', 'a//b')).toMatchObject({ text: 'a//yeni/kıta//b', sure: true })
    expect(carry('a//b', 'a//yeni/kıta//b', 'a//c')).toMatchObject({ text: 'a//yeni/kıta//c', sure: true })
    expect(carry('a//b', 'a//yeni/kıta//b', 'a')).toMatchObject({ text: 'a//yeni/kıta', sure: true })
  })

  describe('nakarat', () => {
    const song = 'a/nakarat//b/nakarat//c/nakarat'

    test('değişen tekrar komşularından tanınır', () => {
      expect(carry(song, 'a/nakarat//b/başka//c/nakarat', 'x//a/nakarat//b/nakarat//c/nakarat')).toMatchObject({
        text: 'x//a/nakarat//b/başka//c/nakarat',
        sure: true,
      })
    })

    test('hangi tekrar olduğu anlaşılmıyorsa dokunulmaz', () => {
      const changed = 'a/nakarat//b/başka//c/nakarat'
      expect(carry(song, changed, 'x/nakarat//y/nakarat')).toMatchObject({ fitted: 0, misfit: 'ambiguous' })
      expect(carry(song, changed, 'x/nakarat')).toMatchObject({ fitted: 0, misfit: 'ambiguous' })
      expect(carry(song, changed, 'a/nakarat')).toMatchObject({ fitted: 0, misfit: 'ambiguous' })
    })

    test('ekleme de tekrarların hangisinin altına geleceğini bilmeden yapılmaz', () => {
      const added = 'a/nakarat//b/nakarat/ek//c/nakarat'
      expect(carry(song, added, 'x/nakarat//y')).toMatchObject({ fitted: 0, misfit: 'ambiguous' })
      expect(carry(song, added, 'z//b/nakarat//y/nakarat')).toMatchObject({ text: 'z//b/nakarat/ek//y/nakarat' })
    })

    test('hepsi değiştiyse hepsi değişir', () => {
      expect(carry(song, 'a/N//b/N//c/N', 'x/nakarat//y/nakarat//z/nakarat')).toMatchObject({
        text: 'x/N//y/N//z/N',
        fitted: 3,
        total: 3,
        sure: true,
      })
      expect(carry(song, 'a/N//b/N//c/N', 'x/nakarat//y')).toMatchObject({ text: 'x/N//y', fitted: 1, total: 3, sure: false })
    })
  })

  test('hedefte dize iki yerdeyse komşusu tanınan seçilir, yoksa hiçbiri', () => {
    expect(carry('a/gece/b', 'a/akşam/b', 'gece/x/a/gece/b')).toMatchObject({ text: 'gece/x/a/akşam/b', sure: true })
    expect(carry('a/gece/b', 'a/akşam/b', 'gece/x/gece')).toMatchObject({ fitted: 0, misfit: 'ambiguous' })
  })

  test('birkaç değişikliğin uyan kısmı yapılır ve sayılır', () => {
    expect(carry('a/b/c/d/e', 'A/b/C/d/E', 'a/b/x/d/e')).toMatchObject({
      text: 'A/b/x/d/E',
      fitted: 2,
      total: 3,
      sure: false,
      leftOut: [
        { type: 'removed', text: 'c' },
        { type: 'added', text: 'C' },
      ],
    })
  })

  test('yan yana değişen dizeler tek tek aranır', () => {
    expect(carry('a/b', 'A/B', 'x/b')).toMatchObject({ text: 'x/B', fitted: 1, total: 2, sure: false })
  })

  test('yan yana dizeler yer değiştirse de sonuç aynıdır', () => {
    expect(carry('a/b/c', 'b/a/c', 'a/b/c').text).toBe('b/a/c')
  })

  test('değişiklik zaten varsa ikinci kez yapılmaz', () => {
    expect(carry('a/gece', 'a/akşam', 'a/akşam/c')).toMatchObject({ fitted: 0, total: 0, misfit: 'present' })
    expect(carry('a/b', 'a/yeni/b', 'a/yeni/b/c')).toMatchObject({ fitted: 0, total: 0, misfit: 'present' })
    expect(carry('a/b/c', 'A/b/C', 'A/b/c')).toMatchObject({ text: 'A/b/C', fitted: 1, total: 1, sure: true, leftOut: [] })
  })

  test('boş satır silmek ve eklemek de komşularıyla bulunur', () => {
    expect(carry('a//b//c', 'a/b//c', 'x//a//b//d')).toMatchObject({ text: 'x//a/b//d', sure: true })
    expect(carry('a/b', 'a//b', 'x//a/b')).toMatchObject({ text: 'x//a//b', sure: true })
    expect(carry('a//b', 'a/b', 'x//y')).toMatchObject({ fitted: 0 })
  })

  test('kendi üst versiyonuna uygulamak hep aynı metni verir', () => {
    // Every pair of short texts over few different lines, so repeats and blank lines meet in all ways.
    const alphabet = ['a', 'b', '']
    const all: string[] = []
    for (let n = 1; n <= 4; n++)
      for (let i = 0; i < alphabet.length ** n; i++)
        all.push(Array.from({ length: n }, (_, k) => alphabet[Math.floor(i / alphabet.length ** k) % alphabet.length]!).join('\n'))
    const wrong: string[] = []
    for (const parent of all)
      for (const text of all) {
        if (parent === text) continue
        const carried = carryChanges(parent, text, parent)
        if (carried.sure && carried.text !== text) wrong.push(JSON.stringify([parent, text, carried.text]))
      }
    expect(wrong.slice(0, 5)).toEqual([])
  })
})

describe('carryTargets', () => {
  let clock = 0
  const version = (id: string, parentId: string | null, text: string): Version => ({
    id,
    poemId: 'p',
    parentId,
    name: id,
    nameUpdatedAt: 1,
    text: lines(text),
    createdAt: ++clock,
  })
  const ana = version('ana', null, 'gece/b/c')
  const k2 = version('k2', ana.id, 'gece/B/c')
  const k3 = version('k3', k2.id, 'gece/B/C')
  const son = version('son', ana.id, 'sabah/b/c')
  const akşam = version('akşam', ana.id, 'akşam/b/c')
  const altı = version('altı', akşam.id, 'akşam/b/ç')
  const tree = [ana, k2, k3, son, akşam, altı]

  test('kendisi, üstü ve altındakiler yoktur; uçlar ve uymayanlar bellidir', () => {
    expect(carryTargets(tree, akşam.id).map((t) => [t.version.id, t.isTip, canTake(t), t.carried.text.split('\n').join('/')])).toEqual([
      ['k2', false, true, 'akşam/B/c'],
      ['k3', true, true, 'akşam/B/C'],
      ['son', true, false, 'sabah/b/c'],
    ])
  })

  test('sonucu altında olan ikinci kez alınmaz', () => {
    const again = carryTargets([...tree, version('k3 · akşam', k3.id, 'akşam/B/C')], akşam.id)
    expect(again.find((t) => t.version.id === 'k3')).toMatchObject({ taken: true, isTip: false })
    expect(again.find((t) => t.version.id === 'k3 · akşam')!.carried.misfit).toBe('present')
    expect(again.filter(canTake).map((t) => t.version.id)).toEqual(['k2'])
  })

  test('ilk versiyonun ve bilinmeyenin değişikliği yoktur', () => {
    expect(carryTargets(tree, ana.id)).toEqual([])
    expect(carryTargets(tree, 'yok')).toEqual([])
  })
})
