import { cn } from "cn"
import {
  Brain,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FileDiff,
  GitBranch,
  PencilLine,
  Terminal,
} from "lucide-react"
import type { ReactNode } from "react"
import { ClaudeIcon } from "@/features/providers/ProviderIcon"
import type { ThreadRows } from "@/lib/uiPreferences"
import { Bar, Line, Picture } from "./PictureParts.tsx"

function Fold({
  icon,
  label,
  open,
  children,
}: {
  readonly icon: ReactNode
  readonly label: string
  readonly open: boolean
  readonly children: ReactNode
}) {
  return (
    <Picture className="justify-start gap-1.5 pt-3">
      <span className="flex items-center gap-1 text-foreground [&_svg]:size-3 [&_svg]:shrink-0">
        <Line icon={icon}>{label}</Line>
        {open ? <ChevronDown /> : <ChevronRight />}
      </span>
      {open && <span className="flex flex-col gap-0.5 border-l pl-2.5">{children}</span>}
      <Bar className="mt-1 w-11/12 shrink-0" />
      {!open && <Bar className="w-3/5 shrink-0" />}
    </Picture>
  )
}

export function ThinkingPicture({ open }: { readonly open: boolean }) {
  return (
    <Fold icon={<Brain />} label="The dates are read as text" open={open}>
      <span className="truncate">So the range never matches.</span>
      <span className="truncate">Parsing them first should fix it.</span>
    </Fold>
  )
}

export function ToolCallsPicture({ open }: { readonly open: boolean }) {
  return (
    <Fold icon={<Terminal />} label="Ran 2 commands" open={open}>
      <span className="truncate font-mono text-[10.5px]">npm test</span>
      <span className="truncate font-mono text-[10.5px]">npm run lint</span>
    </Fold>
  )
}

const THREADS = [
  {
    title: "CSV export",
    branch: "csv-export",
    doing: "Editing export.ts",
    time: "2m",
    working: true,
  },
  { title: "Fix the login", branch: "fix-login", doing: "2 files", time: "1h", working: false },
] as const

export function ThreadRowsPicture({ rows }: { readonly rows: ThreadRows }) {
  return (
    <Picture className={cn("h-32 justify-start pt-3.5", rows === "full" ? "gap-2.5" : "gap-1.5")}>
      {THREADS.map(({ title, branch, doing, time, working }) => (
        <span key={title} className="flex flex-col">
          <span className="flex items-center gap-1.5 [&_svg]:size-3 [&_svg]:shrink-0">
            {rows === "minimal" &&
              (working ? (
                <PencilLine className="text-primary" />
              ) : (
                <CircleCheck className="text-success" />
              ))}
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</span>
            {rows === "minimal" ? (
              time
            ) : (
              <span
                className={cn(
                  "flex items-center gap-1",
                  working ? "text-foreground" : "text-success",
                )}
              >
                {working ? "Working" : "Review"}
                {working ? <PencilLine /> : <FileDiff />}
              </span>
            )}
          </span>
          {rows === "full" && (
            <>
              <span className="truncate">{doing}</span>
              <span className="flex items-center gap-1.5">
                <Line icon={<GitBranch />}>
                  <span className="font-mono text-[10.5px]">{branch}</span>
                </Line>
                <span className="ml-auto">{time}</span>
                <ClaudeIcon className="size-3" />
              </span>
            </>
          )}
        </span>
      ))}
      {rows === "minimal" && (
        <>
          <Bar className="mt-1.5 w-2/3" />
          <Bar className="mt-1.5 w-1/2" />
        </>
      )}
    </Picture>
  )
}
