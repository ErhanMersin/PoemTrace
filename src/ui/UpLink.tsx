import type { ComponentChildren } from 'preact'
import { goUp, href, type Route } from './router'

/** The way to the screen above, for the top bar. */
export function UpLink({ to, children }: { to: Route; children: ComponentChildren }) {
  return (
    <a
      class="button quiet"
      href={href(to)}
      onClick={(event) => {
        event.preventDefault()
        void goUp(to)
      }}
    >
      {children}
    </a>
  )
}
