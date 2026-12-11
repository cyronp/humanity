import type { FilePreviewKind } from "@humanity/contracts"
import { Streamdown } from "streamdown"
import "streamdown/styles.css"

const svgSource = (text: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`

export default function FilePreview({
  kind,
  text,
}: {
  readonly kind: FilePreviewKind
  readonly text: string
}) {
  if (kind === "svg") {
    return (
      <div className="flex min-h-full items-center justify-center bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-6">
        <img src={svgSource(text)} alt="SVG preview" className="max-h-full max-w-full" />
      </div>
    )
  }
  return (
    <article className="mx-auto max-w-3xl px-6 py-5">
      <Streamdown className="text-sm leading-relaxed [&_pre]:text-xs" mode="static">
        {text}
      </Streamdown>
    </article>
  )
}
