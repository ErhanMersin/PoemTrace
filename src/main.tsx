import { render } from 'preact'
import { openRepo } from './storage/repo'
import { App } from './ui/App'
import { LoadFailed } from './ui/LoadFailed'
import { OpenElsewhere } from './ui/OpenElsewhere'
import { guardWrites, holdAlone } from './ui/singleWindow'
import './ui/styles.css'

const root = document.getElementById('app')!

holdAlone({
  // The blocked screen always comes between two active ones, so the app starts from what is stored.
  active: (hold) =>
    void openRepo().then(
      (repo) => hold.held && render(<App repo={guardWrites(repo, hold)} hold={hold} />, root),
      () => hold.held && render(<LoadFailed />, root),
    ),
  blocked: (takeOver) => render(<OpenElsewhere onTakeOver={takeOver} />, root),
})
