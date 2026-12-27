import { useState } from 'preact/hooks'
import type { Repo } from '../storage/repo'
import { createAutosave, type Autosave } from './autosave'
import { BackupView } from './BackupView'
import { CarryView } from './CarryView'
import { CompareView } from './CompareView'
import { Editor } from './Editor'
import { PoemList } from './PoemList'
import { href, useRoute, type Route } from './router'
import type { Hold } from './singleWindow'
import { TreeView } from './TreeView'
import { UpdateBar } from './UpdateBar'
import { VersionPreview } from './VersionPreview'

export function App({ repo, hold }: { repo: Repo; hold: Hold }) {
  const route = useRoute()
  const [failing, setFailing] = useState(false)
  const [autosave] = useState(() => createAutosave(repo, setFailing, hold))

  return (
    <>
      {failing && (
        <p class="save-warning" role="alert">
          Kaydedilemedi. Yazmaya devam edince yeniden denenir.
        </p>
      )}
      {screen(route, { repo, autosave })}
      {/*
        No file is still on its way into the poems, everything typed is stored, and no other window has
        taken the poems meanwhile. After an import that failed it stays, so that the message is seen.
      */}
      <UpdateBar
        maySafely={async () =>
          (await autosave.runningImport()) !== false && (await autosave.settled()) && (await hold.confirm())
        }
      />
    </>
  )
}

/** Keyed by address: each screen loads what it shows once, when it opens. */
function screen(route: Route, props: { repo: Repo; autosave: Autosave }) {
  const key = href(route)
  switch (route.screen) {
    case 'list':
      return <PoemList key={key} {...props} />
    case 'backup':
      return <BackupView key={key} {...props} />
    case 'poem':
      return <Editor key={key} {...props} poemId={route.poemId} />
    case 'tree':
      return <TreeView key={key} {...props} poemId={route.poemId} />
    case 'version':
      return <VersionPreview key={key} {...props} poemId={route.poemId} versionId={route.versionId} />
    case 'carry':
      return <CarryView key={key} {...props} poemId={route.poemId} versionId={route.versionId} />
    case 'compare':
      return <CompareView key={key} {...props} poemId={route.poemId} fromId={route.fromId} toId={route.toId} />
  }
}
