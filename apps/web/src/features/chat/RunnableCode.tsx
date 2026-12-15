import type { Session } from "@humanity/contracts"
import { SquareTerminal } from "lucide-react"
import type { ExtraProps } from "streamdown"
import { cloneElement, type ComponentProps, isValidElement, useState } from "react"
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
    <div {...(rest as ComponentProps<"div">)} className="relative">
      {body}
      <RunButton session={session} code={block.code} />
    </div>
  )
}

function RunButton({ session, code }: { readonly session: Session; readonly code: string }) {
  const run = useRunInTerminal(session)
  const [error, setError] = useState<string>()
  return (
    <div className="pointer-events-none absolute right-2 bottom-2 z-10 flex flex-col items-end gap-1">
      {error !== undefined && (
        <p className="pointer-events-auto max-w-72 rounded-md border bg-popover px-2 py-1 text-xs text-destructive shadow-sm">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          setError(undefined)
          void run(code).then(setError)
        }}
        title="Type this command in the thread's terminal and run it"
        className="pointer-events-auto flex items-center gap-1.5 rounded-md border bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <SquareTerminal className="size-3.5" />
        Run in terminal
      </button>
    </div>
  )
}
