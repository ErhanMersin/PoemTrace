import type { ComponentChildren } from 'preact'
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { screenChanged } from './secondTap'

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
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => {
      removed.current = true
      element.close()
      screenChanged()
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
