import { parseContentBlocks } from '@dona-linna/shared'

/**
 * Texto institucional renderizado como elementos React: "## título", "- item" e parágrafos.
 * Nenhum HTML do conteúdo é interpretado (sem dangerouslySetInnerHTML) — proteção contra XSS.
 */
export function ContentBlocks({ body }: { body: string }) {
  const blocks = parseContentBlocks(body)
  return (
    <div className="flex max-w-prose flex-col gap-5 text-[0.98rem] leading-relaxed text-ink">
      {blocks.map((b, i) =>
        b.type === 'h2' ? (
          <h2 key={i} className="mt-4 font-serif text-[1.6rem] italic text-ink">
            {b.text}
          </h2>
        ) : b.type === 'ul' ? (
          <ul key={i} className="flex list-disc flex-col gap-1.5 pl-5">
            {b.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-line">
            {b.text}
          </p>
        ),
      )}
    </div>
  )
}
