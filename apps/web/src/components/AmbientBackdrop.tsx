export function AmbientBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="ireport-aurora absolute inset-0" />
      <div className="ireport-grid-overlay absolute inset-0 opacity-75" />
    </div>
  )
}
