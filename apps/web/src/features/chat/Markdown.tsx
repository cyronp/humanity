import { cn } from "cn"
import { memo, useMemo } from "react"
import { defaultRemarkPlugins, Streamdown } from "streamdown"
import "streamdown/styles.css"
import { useResolvedTheme } from "@/features/terminal/theme"
import { useColorTheme } from "@/lib/theme"
import { remarkFileLinks } from "./chatLinks.ts"
import { StillWriting } from "./chatThread.ts"
import { lazyMermaidPlugin, mermaidTheme } from "./mermaidPlugin.ts"
import { MarkdownImage, MarkdownInlineCode, MarkdownLink } from "./RichLinks.tsx"
import { remarkReferences } from "./richText.ts"
import { MarkdownPre } from "./MarkdownPre.tsx"

const plugins = { mermaid: lazyMermaidPlugin }

const remarkPlugins = [...Object.values(defaultRemarkPlugins), remarkFileLinks, remarkReferences]

const components = {
  a: MarkdownLink,
  img: MarkdownImage,
  inlineCode: MarkdownInlineCode,
  pre: MarkdownPre,
}

const WORDS_FADE_IN = {
  animation: "fadeIn",
  duration: 120,
  easing: "ease-out",
  stagger: 8,
  maxBacklogMs: 120,
} as const

const SIZE = {
  reading:
    "text-sm leading-relaxed [&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base [&_h4]:text-sm [&_pre]:text-2sm [&_[data-streamdown=inline-code]]:text-[0.86em]",
  compact:
    "text-sm leading-relaxed [&_h1]:text-lg [&_h2]:text-base [&_h3]:text-sm [&_h4]:text-sm [&_pre]:text-xs",
  plan: "text-sm leading-relaxed [&_h1]:text-base [&_h2]:text-base [&_h3]:text-sm [&_h4]:text-sm [&_pre]:text-2sm [&_[data-streamdown=inline-code]]:text-[0.86em]",
  note: "note-text space-y-1.5 text-2sm leading-normal [&_h1]:text-sm [&_h2]:text-sm [&_h3]:text-2sm [&_h4]:text-2sm [&_pre]:text-xs",
}

export const Markdown = memo(function Markdown({
  text,
  size = "compact",
  streaming = false,
}: {
  readonly text: string
  readonly size?: keyof typeof SIZE
  readonly streaming?: boolean
}) {
  const [colorTheme] = useColorTheme()
  const theme = useResolvedTheme()
  const mermaid = useMemo(() => mermaidTheme(theme), [theme])
  return (
    <StillWriting.Provider value={streaming}>
      <Streamdown
        key={`${colorTheme}-${theme}`}
        className={cn(
          SIZE[size],
          (size === "reading" || size === "plan") && "agent-reply",
          !streaming && "[&_p]:text-pretty",
        )}
        mode={streaming ? "streaming" : "static"}
        isAnimating={streaming}
        animated={WORDS_FADE_IN}
        plugins={plugins}
        mermaid={mermaid}
        remarkPlugins={remarkPlugins}
        components={components}
      >
        {text}
      </Streamdown>
    </StillWriting.Provider>
  )
})
