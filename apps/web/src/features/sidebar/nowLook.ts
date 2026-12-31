import {
  CircleAlert,
  CircleX,
  Clock,
  FileDiff,
  GitMerge,
  MessageCircleQuestionMark,
  PencilLine,
  Terminal,
  Wrench,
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
  question: { icon: MessageCircleQuestionMark, tone: "warning" },
  plan: { icon: PLAN_ICON, tone: "warning" },
  command: { icon: Terminal, tone: "warning" },
  tool: { icon: Wrench, tone: "warning" },
  input: { icon: MessageCircleQuestionMark, tone: "warning" },
  working: { icon: PixelLoader, tone: "active" },
  error: { icon: CircleAlert, tone: "destructive" },
  checks: { icon: CircleX, tone: "destructive" },
  review: { icon: FileDiff, tone: "success" },
  merging: { icon: GitMerge, tone: "active" },
  later: { icon: Clock, tone: "active" },
}

export const MONO: ReadonlySet<NowKind> = new Set(["change", "command", "tool"])
