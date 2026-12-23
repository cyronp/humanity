import type { Session } from "@humanity/contracts"
import { SquareTerminal } from "lucide-react"
import type { ExtraProps } from "streamdown"
import { cloneElement, type ComponentProps, isValidElement, type ReactNode, useState } from "react"
import { SHELL_LANGUAGES, useRunInTerminal } from "@/features/terminal/runInTerminal"
import { useChatThread } from "./RichLinks.tsx"

interface HastNode {
  readonly type: string
  readonly value?: string
  readonly tagName?: string
  readonly properties?: { readonly className?: unknown }
  readonly children?: ReadonlyArray<HastNode>
}

const textOf = (node: HastNode): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("")

export const shellBlockOf = (
  node: HastNode | undefined,
): { readonly language: string; readonly code: string } | undefined => {
  const code = node?.children?.find((child) => child.tagName === "code")
  if (code === undefined) return undefined
  const classes = code.properties?.className
  const list = Array.isArray(classes) ? classes.map(String) : []
  const language = list.find((name) => name.startsWith("language-"))?.slice("language-".length)
  if (language === undefined || !SHELL_LANGUAGES.has(language.toLowerCase())) return undefined
  return { language, code: textOf(code) }
}

export function MarkdownPre({
  children,
  node,
  ref: _ref,
  ...rest
}: ComponentProps<"pre"> & ExtraProps) {
  const session = useChatThread()
  const block = session === null ? undefined : shellBlockOf(node as HastNode | undefined)
  const body = isValidElement(children)
    ? cloneElement(children, { "data-block": "true" } as Record<string, string>)
    : children
  if (session === null || block === undefined || session.status === "ended") {
    return <div {...(rest as ComponentProps<"div">)}>{body}</div>
  }
  return (
    <div {...(rest as ComponentProps<"div">)}>
      <RunnableBlock session={session} code={block.code}>
        {body}
      </RunnableBlock>
    </div>
  )
}

function RunnableBlock({
  session,
  code,
  children,
}: {
  readonly session: Session
  readonly code: string
  readonly children: ReactNode
}) {
  const run = useRunInTerminal(session)
  const [error, setError] = useState<string>()
  return (
    <div className="relative my-4 *:data-[streamdown=code-block]:my-0">
      {children}
      <button
        type="button"
        onClick={() => {
          setError(undefined)
          void run(code).then(setError)
        }}
        title="Type this command in the thread's terminal and run it"
        className="absolute top-[9px] right-20 z-10 flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <SquareTerminal className="size-3.5" />
        Run in terminal
      </button>
      {error !== undefined && (
        <p role="alert" className="mt-2 text-2sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
