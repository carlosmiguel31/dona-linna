/** Aviso informativo configurado no painel (texto puro, sem links ou HTML). */
export function AnnouncementBar({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <aside
      aria-label="Aviso da loja"
      className="bg-cocoa px-4 py-2 text-center text-[0.8rem] tracking-wide text-white"
    >
      {text}
    </aside>
  )
}
