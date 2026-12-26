import { render } from 'preact'
import { openRepo } from './storage/repo'
import { App } from './ui/App'
import { LoadFailed } from './ui/LoadFailed'
import './ui/styles.css'

const root = document.getElementById('app')!
openRepo().then(
  (repo) => render(<App repo={repo} />, root),
  () => render(<LoadFailed />, root),
)
