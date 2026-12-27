import { useEffect, useState } from 'preact/hooks'
import { screenChanged } from './secondTap'

export type Route =
  | { screen: 'list' }
  | { screen: 'backup' }
  | { screen: 'poem'; poemId: string }
  | { screen: 'tree'; poemId: string }
  | { screen: 'version'; poemId: string; versionId: string }
  | { screen: 'carry'; poemId: string; versionId: string }
  | { screen: 'compare'; poemId: string; fromId: string; toId: string }

/** Unknown addresses are the list. */
export function parseRoute(hash: string): Route {
  if (hash === '#/yedek') return { screen: 'backup' }
  const [, comparedIn, fromId, toId] = /^#\/siir\/([^/]+)\/agac\/([^/]+)\/kiyasla\/([^/]+)$/.exec(hash) ?? []
  if (comparedIn) return { screen: 'compare', poemId: comparedIn, fromId: fromId!, toId: toId! }
  const [, poemId, tree, versionId, carry] = /^#\/siir\/([^/]+)(\/agac(?:\/([^/]+)(\/uygula)?)?)?$/.exec(hash) ?? []
  if (!poemId) return { screen: 'list' }
  if (versionId) return { screen: carry ? 'carry' : 'version', poemId, versionId }
  return { screen: tree ? 'tree' : 'poem', poemId }
}

export function href(route: Route): string {
  switch (route.screen) {
    case 'list':
      return '#/'
    case 'backup':
      return '#/yedek'
    case 'poem':
      return `#/siir/${route.poemId}`
    case 'tree':
      return `#/siir/${route.poemId}/agac`
    case 'version':
      return `#/siir/${route.poemId}/agac/${route.versionId}`
    case 'carry':
      return `#/siir/${route.poemId}/agac/${route.versionId}/uygula`
    case 'compare':
      return `#/siir/${route.poemId}/agac/${route.fromId}/kiyasla/${route.toId}`
  }
}

/**
 * Shows a screen above the present one as the back button would: by going back to it, so nothing is
 * added. If the address was opened directly, that screen is not behind; then the first of the
 * entries below it becomes that screen, and the others stay ahead.
 */
export async function goUp(to: Route): Promise<void> {
  const address = href(to)
  // Older browsers do not tell what is behind; there the present entry becomes that screen.
  if (window.navigation as Navigation | undefined) {
    const below = to.screen === 'list' ? address : `${address}/`
    const entries = navigation.entries()
    const present = navigation.currentEntry!.index
    let first = present
    for (let i = present - 1; i >= 0; i--) {
      const behind = addressOf(entries[i]!)
      if (behind === address) {
        await goTo(entries[i]!)
        return
      }
      if (!behind?.startsWith(below)) break
      first = i
    }
    if (first !== present && !(await goTo(entries[first]!))) return
  }
  location.replace(address)
}

/** Undefined for other pages of the same site. */
function addressOf({ url }: NavigationHistoryEntry): string | undefined {
  const [page, hash = ''] = url?.split('#') ?? []
  return page === location.href.split('#')[0] ? href(parseRoute(`#${hash}`)) : undefined
}

/** False if the user went elsewhere meanwhile, which then counts. */
const goTo = ({ key }: NavigationHistoryEntry): Promise<boolean> =>
  navigation.traverseTo(key).finished!.then(
    () => true,
    () => false,
  )

export function useRoute(): Route {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => {
      screenChanged()
      setHash(location.hash)
    }
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return parseRoute(hash)
}
