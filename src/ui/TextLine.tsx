import type { DiffLine } from '../domain/diff'

const MARKS = {
  added: { sign: '+', spoken: 'Eklenen satır: ' },
  removed: { sign: '−', spoken: 'Çıkan satır: ' },
}

/**
 * Copied text is the version's own, for pasting into another: a `div` per line gives one line break
 * each, the `br` keeps an empty line, and what is not the version's cannot be selected (styles.css).
 */
export function TextLine({ line: { type, text } }: { line: DiffLine }) {
  const mark = type === 'same' ? undefined : MARKS[type]
  return (
    <div class={`text-line ${type}`} data-testid="text-line">
      {mark && (
        <>
          <span class="sign" aria-hidden="true">
            {mark.sign}
          </span>
          <span class="visually-hidden">{mark.spoken}</span>
        </>
      )}
      <span data-diff={type}>{text}</span>
      {!text && <br />}
    </div>
  )
}
