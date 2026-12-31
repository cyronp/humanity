import {
  CircleAlert,
  CirclePause,
  CircleX,
  Clock,
  FileDiff,
  Gauge,
  GitMerge,
  MessageCircleQuestionMark,
  Network,
  PencilLine,
  Repeat,
  SquareTerminal,
  Terminal,
} from "lucide-react"
import type { ComponentType, SVGProps } from "react"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { PLAN_ICON } from "@/features/policy/AutonomyPicker"
import type { StatusTone } from "@/features/session/statusTone"
import type { NowKind } from "./threadNow.ts"

export const NOW: Readonly<
  Record<
    NowKind,
    { readonly icon: ComponentType<SVGProps<SVGSVGElement>>; readonly tone: StatusTone }
  >
> = {
  change: { icon: PencilLine, tone: "warning" },
  command: { icon: Terminal, tone: "warning" },
  question: { icon: MessageCircleQuestionMark, tone: "warning" },
  plan: { icon: PLAN_ICON, tone: "warning" },
  error: { icon: CircleAlert, tone: "destructive" },
  checks: { icon: CircleX, tone: "destructive" },
  working: { icon: PixelLoader, tone: "active" },
  agents: { icon: Network, tone: "active" },
  stuck: { icon: Repeat, tone: "warning" },
  review: { icon: FileDiff, tone: "success" },
  merging: { icon: GitMerge, tone: "active" },
  later: { icon: Clock, tone: "quiet" },
  limit: { icon: Gauge, tone: "paused" },
  stopped: { icon: CirclePause, tone: "paused" },
  cli: { icon: SquareTerminal, tone: "quiet" },
  merged: { icon: GitMerge, tone: "merged" },
}

export const MONO: ReadonlySet<NowKind> = new Set(["change", "command"])

export const AT_REST: ReadonlySet<NowKind> = new Set(["limit", "stopped", "cli", "merged"])
