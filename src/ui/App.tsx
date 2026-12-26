import { useState } from 'preact/hooks'
import type { Repo } from '../storage/repo'
import { createAutosave } from './autosave'
import { Editor } from './Editor'
import { PoemList } from './PoemList'
import { useRoute } from './router'

export function App({ repo }: { repo: Repo }) {
  const route = useRoute()
  const [failing, setFailing] = useState(false)
  const [autosave] = useState(() => createAutosave(repo, setFailing))

  return (
    <>
      {failing && (
        <p class="save-warning" role="alert">
          Kaydedilemedi. Yazmaya devam edince yeniden denenir.
        </p>
      )}
      {route.screen === 'list' ? (
        <PoemList repo={repo} autosave={autosave} />
      ) : (
        <Editor key={route.poemId} repo={repo} autosave={autosave} poemId={route.poemId} />
      )}
    </>
  )
}
