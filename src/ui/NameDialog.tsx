import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Dialog } from './Dialog'

interface Props {
  title: string
  initialName: string
  /** If it rejects, the dialog stays open with the typed name. */
  onSubmit: (name: string) => Promise<void>
  onCancel: () => void
}

/** Asks for a version name. */
export function NameDialog({ title, initialName, onSubmit, onCancel }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const [blank, setBlank] = useState(!initialName.trim())

  useLayoutEffect(() => input.current!.select(), [])

  return (
    <Dialog
      title={title}
      failure="Kaydedilemedi. Yeniden dene."
      onSubmit={() => onSubmit(input.current!.value)}
      onCancel={onCancel}
    >
      {(submitting) => (
        <>
          <label for={inputId}>Versiyon adı</label>
          <input
            ref={input}
            id={inputId}
            autocomplete="off"
            enterkeyhint="done"
            defaultValue={initialName}
            onInput={(event) => setBlank(!event.currentTarget.value.trim())}
          />
          <div class="dialog-buttons">
            <button type="button" class="button" disabled={submitting} onClick={onCancel}>
              Vazgeç
            </button>
            <button class="button primary" disabled={submitting || blank}>
              Kaydet
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}
