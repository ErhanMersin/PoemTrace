import { render } from 'preact'
import { openRepo } from './storage/repo'
import { App } from './ui/App'
import { LoadFailed } from './ui/LoadFailed'
import { OpenElsewhere } from './ui/OpenElsewhere'
import { guardSecondTaps, screenChanged } from './ui/secondTap'
import { guardWrites, holdAlone } from './ui/singleWindow'
import { UpdateBar } from './ui/UpdateBar'
import { startUpdates } from './ui/updates'
import './ui/styles.css'

const root = document.getElementById('app')!

guardSecondTaps()
startUpdates()
// Asks the browser not to clear the poems when space runs short. A no changes nothing for the user.
void navigator.storage?.persist?.().catch(() => {})
holdAlone({
  // The blocked screen always comes between two active ones, so the app starts from what is stored.
  active: (hold) => {
    screenChanged()
    void openRepo().then(
      (repo) => hold.held && render(<App repo={guardWrites(repo, hold)} hold={hold} />, root),
      // A new version may be what mends this. Nothing is typed here, so only the hold counts.
      () =>
        hold.held &&
        render(
          <>
            <LoadFailed />
            <UpdateBar maySafely={() => hold.confirm()} />
          </>,
          root,
        ),
    )
  },
  blocked: (takeOver) => render(<OpenElsewhere onTakeOver={takeOver} />, root),
})
