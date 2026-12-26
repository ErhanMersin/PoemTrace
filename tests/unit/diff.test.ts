import { describe, expect, test } from 'vitest'
import { diffLines } from '../../src/domain/diff'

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
