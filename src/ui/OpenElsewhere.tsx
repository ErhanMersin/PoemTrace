export function OpenElsewhere({ onTakeOver }: { onTakeOver: () => void }) {
  return (
    <main class="notice">
      <h1>PoemTrace başka bir pencerede açık.</h1>
      <button class="button primary" onClick={onTakeOver}>
        Burada kullan
      </button>
    </main>
  )
}
