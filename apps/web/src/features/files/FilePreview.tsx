import type { FilePreviewKind, Session } from "@humanity/contracts"
import { type ComponentProps, useMemo } from "react"
import { defaultRemarkPlugins, Streamdown } from "streamdown"
import "streamdown/styles.css"
import { remarkFileLinks } from "@/features/chat/chatLinks"
import { MarkdownPre } from "@/features/chat/MarkdownPre"
import { lazyMermaidPlugin, mermaidTheme } from "@/features/chat/mermaidPlugin"
import {
  ChatThreadProvider,
  MarkdownImage,
  MarkdownInlineCode,
  MarkdownLink,
} from "@/features/chat/RichLinks"
import { useResolvedTheme } from "@/features/terminal/theme"
import { useColorTheme } from "@/lib/theme"

const svgSource = (text: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`

const plugins = { mermaid: lazyMermaidPlugin }

const remarkPlugins = [...Object.values(defaultRemarkPlugins), remarkFileLinks]

const FilePre = (props: ComponentProps<typeof MarkdownPre>) => (
  <MarkdownPre {...props} runs={false} />
)

const components = {
  a: MarkdownLink,
  img: MarkdownImage,
  inlineCode: MarkdownInlineCode,
  pre: FilePre,
}

export default function FilePreview({
  kind,
  text,
  session,
}: {
  readonly kind: FilePreviewKind
  readonly text: string
  readonly session: Session
}) {
  const [colorTheme] = useColorTheme()
  const theme = useResolvedTheme()
  const mermaid = useMemo(() => mermaidTheme(theme), [theme])
  if (kind === "svg") {
    return (
      <div className="flex grow items-center justify-center bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-6">
        <img src={svgSource(text)} alt="SVG preview" className="max-h-full max-w-full" />
      </div>
    )
  }
  return (
    <ChatThreadProvider session={session}>
      <article data-chat-images="" className="mx-auto w-full max-w-3xl px-6 py-5">
        <Streamdown
          key={`${colorTheme}-${theme}`}
          className="text-sm leading-relaxed [&_pre]:text-xs"
          mode="static"
          plugins={plugins}
          mermaid={mermaid}
          remarkPlugins={remarkPlugins}
          components={components}
        >
          {text}
        </Streamdown>
      </article>
    </ChatThreadProvider>
  )
}
