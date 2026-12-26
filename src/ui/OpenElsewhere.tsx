export function OpenElsewhere({ onTakeOver }: { onTakeOver: () => void }) {
  return (
    <main class="notice">
      <h1>PoemTrace başka bir pencerede açık.</h1>
      <p>Şiirlerin güvende. Burada devam etmek için “Burada kullan”a dokun.</p>
      <button class="button primary" onClick={onTakeOver}>
        Burada kullan
      </button>
    </main>
  )
}
