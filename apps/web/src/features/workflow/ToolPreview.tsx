import type { WorkflowTool } from "@humanity/contracts"
import { cn } from "cn"
import {
  ArrowRight,
  Brain,
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  GitMerge,
  Mic,
  NotepadText,
  TriangleAlert,
} from "lucide-react"
import type { ReactNode } from "react"
import { ProviderIcon } from "@/features/providers/ProviderIcon"

/** A small picture of what a tool puts on screen. Decoration only: the card says it in words. */
export function ToolPreview({ tool }: { readonly tool: WorkflowTool }) {
  return (
    <div
      aria-hidden
      className="flex h-24 flex-col justify-center overflow-hidden px-4 text-[11px] leading-4 text-muted-foreground"
    >
      {PREVIEWS[tool]}
    </div>
  )
}

function Bar({ className }: { readonly className?: string }) {
  return <span className={cn("block h-1.5 rounded-full bg-foreground/12", className)} />
}

function Line({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 [&_svg]:size-3 [&_svg]:shrink-0">
      {icon}
      <span className="truncate">{children}</span>
    </span>
  )
}

function Blank({ children }: { readonly children: string }) {
  return (
    <span className="rounded-sm bg-primary/15 px-0.5 text-foreground ring-1 ring-primary/30">
      {children}
    </span>
  )
}

function Page({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span>{title}</span>
      <span className="flex h-12 flex-col gap-1 rounded-md border bg-background p-1.5">
        {children}
      </span>
    </span>
  )
}

const TURNS = ["done", "done", "done", "broke", "after", "after"] as const
const VOICE = [8, 14, 22, 12, 28, 18, 32, 20, 10, 24, 16, 26, 12, 18, 8]
const HEARD = VOICE.map((height, index) => ({ height, at: index }))

const PREVIEWS: Readonly<Record<WorkflowTool, ReactNode>> = {
  proof: (
    <span className="flex flex-col gap-1">
      <span className="font-medium text-foreground">2 of 3 checks passed</span>
      <Line icon={<CircleCheck className="text-success" />}>Types</Line>
      <Line icon={<CircleCheck className="text-success" />}>Tests</Line>
      <Line icon={<CircleDashed />}>Lint has not run</Line>
    </span>
  ),
  replay: (
    <span className="flex flex-col gap-2">
      <span className="flex items-center">
        {TURNS.map((turn, index) => (
          <span key={index} className={cn("flex items-center", index > 0 && "flex-1")}>
            {index > 0 && <span className="h-px flex-1 bg-border" />}
            <span
              className={cn(
                "size-2.5 rounded-full",
                turn === "broke"
                  ? "bg-destructive ring-3 ring-destructive/25"
                  : turn === "done"
                    ? "bg-success"
                    : "bg-foreground/20",
              )}
            />
          </span>
        ))}
      </span>
      <span className="ml-[60%] -translate-x-1/2 text-center">Tests broke here</span>
    </span>
  ),
  visualChecks: (
    <span className="flex gap-2">
      <Page title="Before">
        <Bar className="w-8" />
        <Bar className="h-4 w-1/2 rounded-sm" />
        <Bar className="w-3/4" />
      </Page>
      <Page title="After">
        <Bar className="w-8" />
        <Bar className="h-4 w-full rounded-sm bg-primary/40" />
        <Bar className="w-3/4" />
      </Page>
    </span>
  ),
  stuck: (
    <span className="flex flex-col gap-1.5">
      <Bar className="w-3/4" />
      <Bar className="w-2/3" />
      <Line icon={<TriangleAlert className="text-warning" />}>
        <span className="text-foreground">The same test failed 4 times</span>
      </Line>
    </span>
  ),
  limitHandoff: (
    <span className="flex flex-col items-center gap-2">
      <span className="flex items-center gap-3 [&_svg]:size-5">
        <span className="opacity-40">
          <ProviderIcon provider="claude-code" />
        </span>
        <ArrowRight className="size-3.5!" />
        <ProviderIcon provider="codex" />
      </span>
      Out until 6 PM. Continue with Codex?
    </span>
  ),
  dictation: (
    <span className="flex items-center gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Mic className="size-3.5" />
      </span>
      <span className="flex h-8 flex-1 items-center gap-1">
        {HEARD.map(({ height, at }) => (
          <span key={at} className="w-1 rounded-full bg-primary/50" style={{ height }} />
        ))}
      </span>
    </span>
  ),
  library: (
    <span className="flex flex-col gap-1.5">
      <Line icon={<NotepadText />}>Review a branch</Line>
      <span className="leading-5 text-foreground/80">
        Review <Blank>branch</Blank> against <Blank>base</Blank> and list what could break.
      </span>
    </span>
  ),
  memory: (
    <span className="flex flex-col gap-1.5">
      <Line icon={<Brain />}>Every thread gets</Line>
      <span className="text-foreground/80">Prices are in cents.</span>
      <span className="text-foreground/80">Run the tests before finishing.</span>
    </span>
  ),
  briefing: (
    <span className="flex flex-col gap-1">
      <span className="font-medium text-foreground">Since you were away</span>
      <Line icon={<CircleCheck className="text-success" />}>CSV export finished</Line>
      <Line icon={<CircleAlert className="text-destructive" />}>Login tests failed</Line>
    </span>
  ),
  mergeTools: (
    <span className="flex flex-col gap-1.5">
      <Line icon={<GitMerge />}>Three branches together</Line>
      <Line icon={<Check className="text-success" />}>invoices</Line>
      <Line icon={<TriangleAlert className="text-warning" />}>auth and login change one file</Line>
    </span>
  ),
  arena: (
    <span className="flex gap-2">
      {(["claude-code", "codex", "kiro"] as const).map((provider, index) => (
        <span
          key={provider}
          className={cn(
            "flex h-16 flex-1 flex-col gap-1.5 rounded-md border bg-background p-2",
            index === 1 && "border-primary/60 ring-2 ring-primary/20",
          )}
        >
          <ProviderIcon provider={provider} className="size-3.5" />
          <Bar className="w-full" />
          <Bar className={index === 1 ? "w-1/2 bg-success/60" : "w-3/4"} />
        </span>
      ))}
    </span>
  ),
  outcomes: (
    <span className="flex flex-col gap-2">
      {(
        [
          ["claude-code", "w-4/5"],
          ["codex", "w-3/5"],
          ["kiro", "w-2/5"],
        ] as const
      ).map(([provider, width]) => (
        <span key={provider} className="flex items-center gap-2">
          <ProviderIcon provider={provider} className="size-3.5 shrink-0" />
          <span className="flex-1">
            <Bar className={cn("h-2 bg-primary/50", width)} />
          </span>
        </span>
      ))}
    </span>
  ),
}
