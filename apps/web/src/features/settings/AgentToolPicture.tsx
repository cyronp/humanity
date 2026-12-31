import type { ToolsPreferences } from "@humanity/contracts"
import { cn } from "cn"
import {
  ArrowRight,
  CalendarClock,
  CircleCheck,
  CircleX,
  Globe,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react"
import type { ReactNode } from "react"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { Bar, Line, Picture } from "./PictureParts.tsx"

/** What one of the agent's tools looks like when it is used. */
export function AgentToolPicture({ tool }: { readonly tool: keyof ToolsPreferences }) {
  return <Picture>{PICTURES[tool]}</Picture>
}

const COLUMNS = ["h-6", "h-9", "h-7", "h-12", "h-10", "h-14"]

const PICTURES: Readonly<Record<keyof ToolsPreferences, ReactNode>> = {
  terminals: (
    <span className="flex flex-col rounded-md border bg-background px-2.5 py-2 font-mono text-[10.5px]">
      <span className="text-foreground">$ npm run dev</span>
      <span className="text-ansi-green">Ready on localhost:5173</span>
      <span className="text-foreground">
        $ <span className="inline-block h-3 w-1.5 translate-y-0.5 bg-foreground/70" />
      </span>
    </span>
  ),
  preview: (
    <span className="flex flex-col gap-2">
      <span className="flex items-center rounded-full border bg-background px-2.5 py-1">
        <Line icon={<Globe />}>localhost:5173/reports</Line>
      </span>
      <Line icon={<CircleCheck className="text-success" />}>The page loads without errors</Line>
    </span>
  ),
  checks: (
    <span className="flex flex-col gap-1">
      <Line icon={<CircleCheck className="text-success" />}>Tests passed</Line>
      <Line icon={<CircleX className="text-destructive" />}>Lint found 2 problems</Line>
      <Line icon={<ShieldCheck className="text-success" />}>No secrets in the changes</Line>
    </span>
  ),
  forge: (
    <span className="flex flex-col gap-1">
      <span className="truncate font-medium text-foreground">#42 Add the CSV export</span>
      <Line icon={<CircleX className="text-destructive" />}>The build failed</Line>
      <Line icon={<MessageSquare />}>3 comments to answer</Line>
    </span>
  ),
  visuals: (
    <span className="flex items-end gap-2 border-b pb-px">
      {COLUMNS.map((height, index) => (
        <span
          key={index}
          className={cn(
            "flex-1 rounded-t-sm",
            height,
            index === COLUMNS.length - 1 ? "bg-primary/70" : "bg-primary/30",
          )}
        />
      ))}
    </span>
  ),
  review: (
    <span className="flex flex-col gap-1.5">
      <span className="flex flex-col font-mono text-[10.5px]">
        <span className="truncate bg-destructive/12 px-1.5">- total = price</span>
        <span className="truncate bg-success/12 px-1.5 text-foreground">+ total = price * 100</span>
      </span>
      <Line icon={<MessageSquare className="text-primary" />}>
        <span className="text-foreground">Is the price already in cents?</span>
      </Line>
    </span>
  ),
  openThread: (
    <span className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-md border bg-background p-2">
        <span className="truncate text-foreground">CSV export</span>
        <Bar className="w-3/4" />
      </span>
      <ArrowRight className="size-3.5 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-md border border-primary/50 bg-background p-2">
        <span className="truncate text-foreground">Write the docs</span>
        <Bar className="w-1/2" />
      </span>
    </span>
  ),
  setup: (
    <span className="flex flex-col gap-1">
      <Line icon={<SlidersHorizontal />}>Checks: npm run test</Line>
      <Line icon={<CalendarClock />}>Every weekday at 9:00</Line>
    </span>
  ),
  skills: (
    <span className="flex items-center justify-center gap-3 [&_svg]:shrink-0">
      <ProviderIcon provider="claude-code" className="size-5" />
      <ArrowRight className="size-3.5" />
      <span className="rounded-full border bg-background px-2.5 py-1 text-foreground">
        <Line icon={<Sparkles />}>release-notes</Line>
      </span>
      <ArrowRight className="size-3.5" />
      <ProviderIcon provider="codex" className="size-5" />
    </span>
  ),
}
