/**
 * Where a branch goes when it is held `offset` px below its own place (above, if negative), among
 * branches of these heights. It changes places with another once it is halfway over it. `shift` is how
 * far the place it goes to is from its own.
 */
export function dropPlace(heights: number[], from: number, offset: number): { place: number; shift: number } {
  const step = offset < 0 ? -1 : 1
  let place = from
  let shift = 0
  for (;;) {
    const next = heights[place + step]
    if (next === undefined || Math.abs(offset) <= Math.abs(shift) + next / 2) return { place, shift }
    place += step
    shift += step * next
  }
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const moved = items.filter((_, i) => i !== from)
  moved.splice(to, 0, items[from]!)
  return moved
}
