import { memo } from "react"
import { defaultRemarkPlugins, Streamdown } from "streamdown"
import "streamdown/styles.css"
import { useUiPreferences } from "@/lib/uiPreferences"
import { shikiCodePlugin } from "./codePlugin.ts"
import { remarkFileLinks } from "./chatLinks.ts"
import { MarkdownInlineCode, MarkdownLink } from "./RichLinks.tsx"

const plugins = { code: shikiCodePlugin }

const remarkPlugins = [...Object.values(defaultRemarkPlugins), remarkFileLinks]

const components = { a: MarkdownLink, inlineCode: MarkdownInlineCode }

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
}: {
  readonly text: string
  readonly streaming?: boolean
}) {
  const [{ codeTheme }] = useUiPreferences()
  return (
    <Streamdown
      key={codeTheme}
      className="text-sm leading-relaxed [&_pre]:text-xs"
      mode={streaming ? "streaming" : "static"}
      isAnimating={streaming}
      plugins={plugins}
      remarkPlugins={remarkPlugins}
      components={components}
    >
      {text}
    </Streamdown>
  )
})
