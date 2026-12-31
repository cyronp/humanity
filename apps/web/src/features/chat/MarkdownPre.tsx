import { cloneElement, type ComponentProps, isValidElement, useMemo } from "react"
import type { ExtraProps } from "streamdown"
import { ChatCode } from "./ChatCode.tsx"
import { isPlainText } from "./codeLanguage.ts"
import { isTrace } from "./stackTrace.ts"
import { StackTrace } from "./StackTrace.tsx"

interface HastNode {
  readonly type: string
  readonly value?: string
  readonly tagName?: string
  readonly properties?: { readonly className?: unknown }
  readonly children?: ReadonlyArray<HastNode>
}

const textOf = (node: HastNode): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("")

export const codeBlockOf = (
  node: HastNode | undefined,
): { readonly language: string; readonly code: string } | undefined => {
  const code = node?.children?.find((child) => child.tagName === "code")
  if (code === undefined) return undefined
  const classes = code.properties?.className
  const list = Array.isArray(classes) ? classes.map(String) : []
  const language = list.find((name) => name.startsWith("language-"))?.slice("language-".length)
  return { language: language ?? "", code: textOf(code).trimEnd() }
}

export function MarkdownPre({
  children,
  node,
  runs = true,
  ref: _ref,
  ...rest
}: ComponentProps<"pre"> & ExtraProps & { readonly runs?: boolean }) {
  const block = useMemo(() => codeBlockOf(node as HastNode | undefined), [node])
  if (block === undefined || block.language === "mermaid") {
    const body = isValidElement(children)
      ? cloneElement(children, { "data-block": "true" } as Record<string, string>)
      : children
    return <div {...(rest as ComponentProps<"div">)}>{body}</div>
  }
  if ((isPlainText(block.language) || block.language === "console") && isTrace(block.code)) {
    return <StackTrace text={block.code} />
  }
  return <ChatCode code={block.code} language={block.language} runs={runs} />
}
