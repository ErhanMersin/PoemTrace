import type { ComponentChildren } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { BackupError } from '../backup/backup'
import { screenChanged } from './secondTap'

export interface Result {
  text: string
  failed?: boolean
}

/** Runs one job at a time and keeps what came of it, to be shown until it is dismissed. */
export function useJob<R extends Result>() {
  const [result, setResult] = useState<R | Result>()
  const [busy, setBusy] = useState(false)
  const working = useRef(false)

  /** `failure` is for an error that has no words of its own. */
  async function run(job: () => Promise<R | Result>, failure: string) {
    if (working.current) return
    working.current = true
    setBusy(true)
    // A result that goes leaves what was under it in reach at once.
    screenChanged()
    setResult(undefined)
    let outcome: R | Result
    try {
      outcome = await job()
    } catch (error) {
      outcome = { text: error instanceof BackupError ? error.message : failure, failed: true }
    }
    // What is under the finger may move now.
    screenChanged()
    setResult(outcome)
    working.current = false
    setBusy(false)
  }

  function dismiss() {
    // What was behind the result shows.
    screenChanged()
    setResult(undefined)
  }

  return { result, busy, working, run, dismiss }
}

/** Stays at the foot of the screen, in sight from whichever button was used. */
export function JobResult({ result, children }: { result: Result | undefined; children: ComponentChildren }) {
  return (
    <div class={result ? 'job-result shown' : 'job-result'}>
      <p role="status">{result && !result.failed && result.text}</p>
      {result?.failed && (
        <p class="failure" role="alert">
          {result.text}
        </p>
      )}
      {result && <div class="job-result-buttons">{children}</div>}
    </div>
  )
}
