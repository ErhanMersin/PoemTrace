import { useEffect, useRef, useState } from 'preact/hooks'
import type { Version } from '../domain/types'
import type { PoemState, Repo } from '../storage/repo'
import type { Autosave } from './autosave'
import { goUp } from './router'

interface LoadedPoem {
  state: PoemState | undefined
  failed: boolean
  reload: () => Promise<void>
}

/** The stored poem, read once everything typed has been tried. An unknown poem leads to the list. */
export function usePoem(repo: Repo, autosave: Autosave, poemId: string): LoadedPoem {
  const [state, setState] = useState<PoemState>()
  const [failed, setFailed] = useState(false)
  const shown = useRef(true)

  async function reload() {
    try {
      await autosave.settled()
      const found = await repo.getPoem(poemId)
      if (!shown.current) return
      if (found) setState(found)
      else void goUp({ screen: 'list' })
    } catch {
      if (shown.current) setFailed(true)
    }
  }

  useEffect(() => {
    void reload()
    return () => {
      shown.current = false
    }
  }, [])

  return { state, failed, reload }
}

/** Whether there is unfinished text over this version, also when it could not be stored. */
export function hasDraft(state: PoemState, autosave: Autosave, version: Version): boolean {
  const stored = state.drafts.find((draft) => draft.baseVersionId === version.id)?.text
  const text = autosave.unsavedText(version.poemId, version.id) ?? stored ?? version.text
  return text !== version.text
}

export const shownTitle = (title: string): string => title || 'Adsız şiir'
