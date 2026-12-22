import type { SessionStatus } from "@humanity/contracts"
import { cn } from "cn"
import {
  Archive,
  CircleAlert,
  CircleCheck,
  CirclePause,
  MessageCircleQuestionMark,
} from "lucide-react"
import type { ComponentType, SVGProps } from "react"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { STATUS_TONE, TONE_TEXT, TONE_WORD } from "./statusTone.ts"

export const THREAD_STATE: Record<
  SessionStatus,
  {
    readonly label: string
    readonly word: string
    readonly icon: ComponentType<SVGProps<SVGSVGElement>>
  }
> = {
  running: { label: "Working", word: "Working", icon: PixelLoader },
  waiting_for_human: { label: "Needs input", word: "Input", icon: MessageCircleQuestionMark },
  idle: { label: "Done", word: "Done", icon: CircleCheck },
  interrupted: { label: "Interrupted", word: "Interrupted", icon: CirclePause },
  error: { label: "Stopped with an error", word: "Error", icon: CircleAlert },
  ended: { label: "Ended", word: "Ended", icon: Archive },
}

const ARCHIVED = { label: "Archived", word: "Archived", icon: Archive } as const

const SHOWN_AS_ARCHIVED: ReadonlySet<SessionStatus> = new Set(["ended", "idle", "interrupted"])

export function ThreadStatus({
  status,
  iconOnly = false,
  archived = false,
  quiet = false,
}: {
  readonly status: SessionStatus
  readonly iconOnly?: boolean
  readonly archived?: boolean
  readonly quiet?: boolean
}) {
  const asArchived = archived && SHOWN_AS_ARCHIVED.has(status)
  const state: (typeof THREAD_STATE)[SessionStatus] = asArchived ? ARCHIVED : THREAD_STATE[status]
  const tone = asArchived || (quiet && status === "idle") ? undefined : STATUS_TONE[status]
  return (
    <span
      className={cn("flex shrink-0 items-center gap-1", tone !== undefined && TONE_WORD[tone])}
      title={state.label}
    >
      <state.icon
        className={cn("size-3.5 shrink-0", tone !== undefined && TONE_TEXT[tone])}
        aria-hidden
      />
      {!iconOnly && <span aria-hidden>{state.word}</span>}
      <span className="sr-only">{state.label}</span>
    </span>
  )
}
