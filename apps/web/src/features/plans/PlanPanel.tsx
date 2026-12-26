import {
  type Autonomy,
  type PendingConfirmation,
  type ProposedPlan,
  type Session,
  startingAutonomy,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { type KeyboardEvent, type ReactNode, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { InputGroupTextarea } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { sendKeyPressed } from "@/features/chat/ChatBox"
import { Markdown } from "@/features/chat/Markdown"
import { AutonomyPicker } from "@/features/policy/AutonomyPicker"
import { useDecisionShortcuts } from "@/features/review/decisionShortcuts"
import { TRAY_BUTTON, Tray, TrayFooter, TrayHeader, TrayWell } from "@/features/review/Tray"
import { decideConfirmationAtom } from "@/features/session/atoms"
import { usePlanNote } from "@/features/session/drafts"
import { useAction } from "@/lib/useAction"

function Key({ children }: { readonly children: string }) {
  return (
    <Kbd className="h-4 min-w-0 bg-transparent px-0 text-2xs text-current opacity-70">
      {children}
    </Kbd>
  )
}

export function PlanPanel({
  confirmation,
  plan,
  session,
  readsAbove = false,
  shelf,
}: {
  readonly confirmation: PendingConfirmation
  readonly plan: ProposedPlan
  readonly session: Session
  readonly readsAbove?: boolean
  readonly shelf?: ReactNode
}) {
  const { run: decide, error, pending } = useAction(decideConfirmationAtom)
  const [note, setNote] = usePlanNote(confirmation.id)
  const [picked, setPicked] = useState<Autonomy>()
  const startIn = picked ?? startingAutonomy(session)
  const said = note.trim()
  const noted = said !== ""
  useDecisionShortcuts(`[data-confirmation-id="${confirmation.id}"]`)

  const answer = async (decision: "allow" | "deny") => {
    if (pending) return
    const exit = await decide({
      payload: {
        confirmationId: confirmation.id,
        decision,
        ...(noted ? { comment: said } : {}),
        ...(decision === "allow" ? { startIn } : {}),
      },
    })
    if (Exit.isSuccess(exit)) setNote("")
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!sendKeyPressed(event)) return
    event.preventDefault()
    if (noted) void answer("deny")
  }

  return (
    <div className="@container/composer flex flex-col gap-2">
      {error !== undefined && <ErrorNote title="Your answer was not sent" message={error} />}
      <Tray shelf={shelf}>
        <section
          role="alertdialog"
          aria-label={`The agent proposes a plan: ${plan.title}`}
          data-confirmation-id={confirmation.id}
          className="flex min-w-0 flex-col"
        >
          <TrayHeader title="Start on this plan?" />
          <TrayWell className="flex flex-col">
            {!readsAbove && (
              <div
                tabIndex={0}
                aria-label="The plan"
                className="max-h-[min(32rem,45svh)] scroll-fade-y scrollbar-thin overflow-y-auto px-3.5 py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <p className="pb-2 text-lg leading-6 font-medium text-balance">{plan.title}</p>
                <Markdown text={plan.body} size="plan" />
              </div>
            )}
            <div className={cn("flex", !readsAbove && "border-t border-border/60")}>
              <InputGroupTextarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Or say what to change"
                aria-label="What to change in the plan"
                data-decide="comment"
                readOnly={pending}
                rows={1}
                className="max-h-40 min-h-12 px-3.5 pt-3 pb-3 md:text-md"
              />
            </div>
          </TrayWell>
          <TrayFooter>
            <AutonomyPicker
              starting
              value={startIn}
              projectId={session.projectId}
              onChange={setPicked}
              disabled={pending}
            />
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
              <Button
                variant={noted ? "default" : "muted"}
                size="sm"
                onClick={() => void answer("deny")}
                disabled={pending}
                data-decide="deny"
                className={TRAY_BUTTON}
              >
                {noted ? "Ask for changes" : "Keep planning"}
                {!noted && <Key>D</Key>}
              </Button>
              <Button
                variant={noted ? "muted" : "default"}
                size="sm"
                onClick={() => void answer("allow")}
                disabled={pending}
                data-decide="allow"
                className={TRAY_BUTTON}
              >
                {noted ? "Start with note" : "Start"}
                {!noted && <Key>A</Key>}
              </Button>
            </div>
          </TrayFooter>
        </section>
      </Tray>
    </div>
  )
}
