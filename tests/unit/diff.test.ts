import { describe, expect, test } from 'vitest'
import { aroundChanges, diffLines } from '../../src/domain/diff'

describe('diffLines', () => {
  test('değişen satır eski ve yeni olarak görünür', () => {
    expect(diffLines('a\nb\nc', 'a\nx\nc')).toEqual([
      { type: 'same', text: 'a' },
      { type: 'removed', text: 'b' },
      { type: 'added', text: 'x' },
      { type: 'same', text: 'c' },
    ])
  })

  test('kökte üst yoktur, her satır aynı sayılır', () => {
    expect(diffLines(null, 'a\n\nb')).toEqual([
      { type: 'same', text: 'a' },
      { type: 'same', text: '' },
      { type: 'same', text: 'b' },
    ])
  })

  test('sona kıta eklemek eski son satırı değişmiş göstermez', () => {
    expect(diffLines('a', 'a\n\nb').map((l) => l.type)).toEqual(['same', 'added', 'added'])
  })
})

describe('aroundChanges', () => {
  const short = (parent: string, text: string) =>
    aroundChanges(diffLines(parent.split('/').join('\n'), text.split('/').join('\n'))).map((line) => line && line.text)

  test('değişen satır en yakın dolu komşularıyla kalır, gerisi atlanır', () => {
    expect(short('a/b/c/d/e/f', 'a/b/c/D/e/f')).toEqual([null, 'c', 'd', 'D', 'e', null])
    expect(short('a/b//c//d/e', 'a/b//C//d/e')).toEqual([null, 'b', '', 'c', 'C', '', 'd', null])
  })

  test('uzak değişikliklerin arası atlanır, yakınlarınki kalır', () => {
    expect(short('a/b/c/d/e', 'A/b/c/d/E')).toEqual(['a', 'A', 'b', null, 'd', 'e', 'E'])
    expect(short('a/b/c', 'A/b/C')).toEqual(['a', 'A', 'b', 'c', 'C'])
  })
})
