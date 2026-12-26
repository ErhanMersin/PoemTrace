import type { ComponentChildren } from 'preact'
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'

/** Longer than the gap between the two taps of a double tap. */
const DOUBLE_TAP_MS = 400
/** Farther than the second tap strays from the first. */
const DOUBLE_TAP_PX = 40

/** Keeps the second tap on a button of a dialog that has just closed from reaching what was beneath. */
function swallowSecondTap(first: { x: number; y: number }): void {
  const swallow = (event: MouseEvent) => {
    if ((event.target as Element).closest('dialog')) return // Another dialog, opened since.
    if (Math.hypot(event.clientX - first.x, event.clientY - first.y) > DOUBLE_TAP_PX) return
    event.preventDefault()
    event.stopPropagation()
  }
  // Without mousedown the tap cannot move the focus or the cursor either.
  const events = ['mousedown', 'click'] as const
  for (const type of events) addEventListener(type, swallow, true)
  setTimeout(() => {
    for (const type of events) removeEventListener(type, swallow, true)
  }, DOUBLE_TAP_MS)
}

interface Props {
  title: string
  /** Shown when onSubmit rejects; the dialog stays open. */
  failure: string
  /** The caller removes the dialog once this is done. */
  onSubmit: () => Promise<void>
  onCancel: () => void
  children: (submitting: boolean) => ComponentChildren
}

/** A modal form. Escape and the Android back gesture cancel it, and the focus goes back to its opener. */
export function Dialog({ title, failure, onSubmit, onCancel, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const busy = useRef(false)
  const removed = useRef(false)
  const lastTap = useRef({ x: 0, y: 0 })
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => {
      removed.current = true
      element.close()
      swallowSecondTap(lastTap.current)
    }
  }, [])

  async function submit(event: Event) {
    event.preventDefault()
    // A ref, because a second tap can come before the disabled button is drawn.
    if (busy.current) return
    busy.current = true
    setSubmitting(true)
    setFailed(false)
    try {
      await onSubmit()
    } catch {
      busy.current = false
      setSubmitting(false)
      setFailed(true)
    }
  }

  function closed() {
    if (removed.current) return
    // The browser may close it despite the cancelled event; what is being saved still needs it.
    if (busy.current) dialog.current!.showModal()
    else onCancel()
  }

  return (
    <dialog
      ref={dialog}
      class="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (busy.current) event.preventDefault()
      }}
      onClose={closed}
      onClick={(event) => {
        lastTap.current = { x: event.clientX, y: event.clientY }
      }}
    >
      <form onSubmit={submit}>
        <h2 id={titleId}>{title}</h2>
        {children(submitting)}
        {failed && (
          <p class="failure" role="alert">
            {failure}
          </p>
        )}
      </form>
    </dialog>
  )
}
