import { memo, useMemo } from "react"
import { defaultRemarkPlugins, Streamdown } from "streamdown"
import "streamdown/styles.css"
import { useResolvedTheme } from "@/features/terminal/theme"
import { useUiPreferences } from "@/lib/uiPreferences"
import { shikiCodePlugin } from "./codePlugin.ts"
import { remarkFileLinks } from "./chatLinks.ts"
import { lazyMermaidPlugin, mermaidTheme } from "./mermaidPlugin.ts"
import { MarkdownInlineCode, MarkdownLink } from "./RichLinks.tsx"
import { MarkdownPre } from "./RunnableCode.tsx"

const plugins = { code: shikiCodePlugin, mermaid: lazyMermaidPlugin }

const remarkPlugins = [...Object.values(defaultRemarkPlugins), remarkFileLinks]

const components = { a: MarkdownLink, inlineCode: MarkdownInlineCode, pre: MarkdownPre }

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
}: {
  readonly text: string
  readonly streaming?: boolean
}) {
  const [{ codeTheme }] = useUiPreferences()
  const theme = useResolvedTheme()
  const mermaid = useMemo(() => mermaidTheme(theme), [theme])
  return (
    <Streamdown
      key={`${codeTheme}-${theme}`}
      className="text-sm leading-relaxed [&_h1]:text-lg [&_h2]:text-base [&_h3]:text-sm [&_h4]:text-sm [&_pre]:text-xs"
      mode={streaming ? "streaming" : "static"}
      isAnimating={streaming}
      plugins={plugins}
      mermaid={mermaid}
      remarkPlugins={remarkPlugins}
      components={components}
    >
      {text}
    </Streamdown>
  )
})
