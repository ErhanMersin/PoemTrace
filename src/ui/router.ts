import { useEffect, useState } from 'preact/hooks'

export type Route =
  | { screen: 'list' }
  | { screen: 'poem'; poemId: string }
  | { screen: 'tree'; poemId: string }
  | { screen: 'version'; poemId: string; versionId: string }

/** Unknown addresses are the list. */
export function parseRoute(hash: string): Route {
  const [, poemId, tree, versionId] = /^#\/siir\/([^/]+)(\/agac(?:\/([^/]+))?)?$/.exec(hash) ?? []
  if (!poemId) return { screen: 'list' }
  if (versionId) return { screen: 'version', poemId, versionId }
  return { screen: tree ? 'tree' : 'poem', poemId }
}

export function href(route: Route): string {
  switch (route.screen) {
    case 'list':
      return '#/'
    case 'poem':
      return `#/siir/${route.poemId}`
    case 'tree':
      return `#/siir/${route.poemId}/agac`
    case 'version':
      return `#/siir/${route.poemId}/agac/${route.versionId}`
  }
}

export function useRoute(): Route {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return parseRoute(hash)
}
