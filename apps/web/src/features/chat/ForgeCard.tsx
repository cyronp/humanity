import { useAtomValue } from "@effect/atom-react"
import type { CiState, ForgeCard, ForgeLookup } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import {
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  FolderGit2,
  type LucideIcon,
} from "lucide-react"
import { PULL_REQUEST_STATE } from "@/features/session/panel/PullRequestHeading"
import { formatTimeAgo, useNow } from "@/lib/elapsed"
import { type ForgeLink, forgeLookupOf } from "./chatLinks.ts"
import { forgeCardAtom } from "./richAtoms.ts"

const CHECKS: Readonly<
  Record<CiState, { readonly label: string; readonly icon: LucideIcon; readonly tone: string }>
> = {
  passing: { label: "Checks passed", icon: CircleCheck, tone: "text-success" },
  failing: { label: "Checks failed", icon: CircleX, tone: "text-destructive" },
  pending: { label: "Checks running", icon: CircleDashed, tone: "text-warning" },
}

const ISSUE_STATE = {
  open: { label: "Open", Icon: CircleDot, tone: "text-git-added" },
  closed: { label: "Closed", Icon: CircleCheck, tone: "text-git-merged" },
}

export const forgeCardState = ({ kind, state }: ForgeCard) => {
  if (state === null) return undefined
  if (kind === "pull") return PULL_REQUEST_STATE[state]
  return ISSUE_STATE[state === "open" ? "open" : "closed"]
}

export const forgeKindIcon = (kind: ForgeLink["kind"]): LucideIcon =>
  kind === "pull" ? PULL_REQUEST_STATE.open.Icon : kind === "issue" ? CircleDot : FolderGit2

export function CardState({ card }: { readonly card: ForgeCard }) {
  const state = forgeCardState(card)
  if (state === undefined) return null
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 font-medium", state.tone)}>
      <state.Icon className="size-3.5" aria-hidden />
      {state.label}
    </span>
  )
}

export function CardChecks({ ci }: { readonly ci: CiState | null }) {
  if (ci === null) return null
  const { icon: Icon, label, tone } = CHECKS[ci]
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <Icon className={cn("size-3.5", tone)} aria-hidden />
      {label}
    </span>
  )
}

export function ForgeDetails({
  forge,
  href,
}: {
  readonly forge: ForgeLink
  readonly href: string
}) {
  const lookup = forgeLookupOf(forge)
  if (lookup !== undefined) return <LookedUp lookup={lookup} forge={forge} href={href} />
  return <Address forge={forge} href={href} />
}

function Address({ forge, href }: { readonly forge: ForgeLink; readonly href: string }) {
  return (
    <>
      <p className="text-2sm font-medium wrap-anywhere">{forge.detail ?? forge.label}</p>
      <p className="wrap-anywhere text-muted-foreground">{href.replace(/^https?:\/\//, "")}</p>
    </>
  )
}

function LookedUp({
  lookup,
  forge,
  href,
}: {
  readonly lookup: ForgeLookup
  readonly forge: ForgeLink
  readonly href: string
}) {
  const result = useAtomValue(forgeCardAtom(lookup))
  const now = useNow(60_000)
  if (AsyncResult.isFailure(result))
    return (
      <>
        <Address forge={forge} href={href} />
        <p className="text-muted-foreground">Could not load its details</p>
      </>
    )
  if (!AsyncResult.isSuccess(result)) return <Address forge={forge} href={href} />
  const card = result.value
  const about = [
    card.author,
    card.date === null ? undefined : formatTimeAgo(card.date, now),
  ].filter((part) => part != null)
  return (
    <>
      <div className="flex justify-between gap-3 text-muted-foreground">
        <span className="min-w-0 truncate">{forge.label}</span>
        <CardState card={card} />
      </div>
      {card.title !== "" && (
        <p className="line-clamp-3 text-2sm font-medium wrap-anywhere">{card.title}</p>
      )}
      {(about.length > 0 || card.ci !== null) && (
        <div className="flex justify-between gap-3 text-muted-foreground">
          <span className="min-w-0 truncate">{about.join(" · ")}</span>
          <CardChecks ci={card.ci} />
        </div>
      )}
    </>
  )
}
