import { cn } from "cn"
import { Terminal } from "lucide-react"
import type { ReactNode } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { TerminalOutput } from "../CodeBlock.tsx"
import { bashOutput, inBackground, stringField } from "../inputs.ts"
import { said, type ToolRenderer } from "../registry.ts"
import { InBackground, Line, Mono } from "./common.tsx"

const UNFRAMED = "rounded-none border-0 bg-transparent dark:bg-transparent"

export function CommandPanel({
  command,
  failed = false,
  children,
}: {
  readonly command: string
  readonly failed?: boolean
  readonly children?: ReactNode
}) {
  return (
    <div
      className={cn("well divide-y overflow-hidden smooth-12", failed && "border-destructive/40")}
    >
      <ScrollArea viewportClassName="max-h-48">
        <pre className="px-2.5 py-2 font-mono leading-5 break-all whitespace-pre-wrap">
          <span className="text-muted-foreground select-none">$ </span>
          {command}
        </pre>
      </ScrollArea>
      {children}
    </div>
  )
}

export const shellRenderer: ToolRenderer = {
  name: "Bash",
  match: (toolName) => toolName === "Bash" || toolName === "PowerShell",
  Icon: () => <Terminal />,
  Summary: ({ input, state }) => {
    const description = stringField(input, "description")
    const command = stringField(input, "command") ?? ""
    const background = inBackground(input)
    if (description === undefined) {
      return (
        <Line
          verb={said(
            state,
            background
              ? { doing: "Starting", done: "Started", asked: "Start" }
              : { doing: "Running", done: "Ran", asked: "Run" },
          )}
        >
          <Mono>{command}</Mono>
          {background && <InBackground />}
        </Line>
      )
    }
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="max-w-3/4 shrink-0 truncate text-foreground/75">{description}</span>
        <Mono>{command}</Mono>
        {background && <InBackground />}
      </span>
    )
  },
  Detail: ({ input, call }) => {
    const structured = bashOutput(call)
    const output = call?.output
    return (
      <CommandPanel command={stringField(input, "command") ?? ""} failed={output?.isError === true}>
        {structured !== undefined ? (
          <>
            {structured.stdout !== "" && (
              <TerminalOutput text={structured.stdout} className={UNFRAMED} links />
            )}
            {structured.stderr !== "" && (
              <TerminalOutput text={structured.stderr} className={UNFRAMED} links />
            )}
            {structured.stdout === "" && structured.stderr === "" && (
              <p className="px-2.5 py-2 text-muted-foreground">No output.</p>
            )}
            {structured.interrupted && (
              <p className="px-2.5 py-2 text-warning">The command was interrupted.</p>
            )}
          </>
        ) : output != null ? (
          <TerminalOutput text={output.content} className={UNFRAMED} links />
        ) : null}
      </CommandPanel>
    )
  },
}
