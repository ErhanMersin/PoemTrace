import { expect, test } from 'vitest'
import { href, parseRoute, type Route } from '../../src/ui/router'

test.each<[string, Route]>([
  ['', { screen: 'list' }],
  ['#/', { screen: 'list' }],
  ['#/yedek', { screen: 'backup' }],
  ['#/siir/a', { screen: 'poem', poemId: 'a' }],
  ['#/siir/a/agac', { screen: 'tree', poemId: 'a' }],
  ['#/siir/a/agac/v/uygula', { screen: 'carry', poemId: 'a', versionId: 'v' }],
  ['#/siir/a/agac/v/kiyasla/w', { screen: 'compare', poemId: 'a', fromId: 'v', toId: 'w' }],
  ['#/siir/a/agac/v', { screen: 'version', poemId: 'a', versionId: 'v' }],
])('%s', (hash, route) => {
  expect(parseRoute(hash)).toEqual(route)
  expect(parseRoute(href(route))).toEqual(route)
})

test.each(['#/baska', '#/siir', '#/siir/', '#/siir/a/dal', '#/siir/a/agac/v/x', '#/siir/a/agac/v/uygula/x', '#/siir/a/agac/v/kiyasla'])('%s: liste', (hash) => {
  expect(parseRoute(hash)).toEqual({ screen: 'list' })
})
