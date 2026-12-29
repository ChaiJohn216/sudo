export function AmbientBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="ireport-aurora absolute inset-0" />
      <div className="ireport-grid-overlay absolute inset-0 opacity-75" />
      <div className="absolute -top-20 -left-16 h-72 w-72 rounded-full bg-sky-400/25 blur-3xl dark:bg-sky-500/20" />
      <div className="absolute top-1/3 -right-20 h-80 w-80 rounded-full bg-indigo-400/22 blur-3xl dark:bg-indigo-500/22" />
      <div className="absolute bottom-20 left-1/4 h-72 w-72 rounded-full bg-emerald-400/18 blur-3xl dark:bg-emerald-500/16" />
    </div>
  )
}
