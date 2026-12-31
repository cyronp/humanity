import { Terminal } from "lucide-react"
import type { ReactNode } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { TerminalOutput } from "../CodeBlock.tsx"
import { bashOutput, inBackground, stringField } from "../inputs.ts"
import { said, type ToolRenderer } from "../registry.ts"
import { InBackground, Line, Mono } from "./common.tsx"

export function CommandPanel({
  command,
  children,
}: {
  readonly command: string
  readonly children?: ReactNode
}) {
  return (
    <div className="min-w-0">
      <ScrollArea viewportClassName="max-h-48">
        <pre className="py-1 font-mono leading-5 break-all whitespace-pre-wrap">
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
      <CommandPanel command={stringField(input, "command") ?? ""}>
        {structured !== undefined ? (
          <>
            {structured.stdout !== "" && <TerminalOutput text={structured.stdout} links />}
            {structured.stderr !== "" && <TerminalOutput text={structured.stderr} links />}
            {structured.stdout === "" && structured.stderr === "" && (
              <p className="py-1 text-muted-foreground">No output.</p>
            )}
            {structured.interrupted && (
              <p className="py-1 text-warning">The command was interrupted.</p>
            )}
          </>
        ) : output != null ? (
          <TerminalOutput text={output.content} links />
        ) : null}
      </CommandPanel>
    )
  },
}
