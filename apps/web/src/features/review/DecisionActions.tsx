import { type ApprovalDecision, plural } from "@humanity/contracts"
import { cn } from "cn"
import { ChevronDown } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"

import { isMac, modPressed } from "@/lib/shortcuts"
import { TRAY_BUTTON, TrayFooter, TrayKey } from "./Tray.tsx"

export interface Verdict {
  readonly decision: ApprovalDecision
  readonly comment?: string
  readonly allowForSession?: true
}

export type Guard = "always-asks" | "secret"

export function DecisionActions({
  toolName,
  pending,
  onDecide,
  lineComments = 0,
  shortcuts = false,
  rulePattern,
  onAllowMatching,
  guard,
  allowLabel,
}: {
  readonly toolName: string
  readonly pending: boolean
  readonly onDecide: (verdict: Verdict) => void
  readonly lineComments?: number
  readonly shortcuts?: boolean
  readonly rulePattern?: string | undefined
  readonly onAllowMatching?: (() => void) | undefined
  readonly guard?: Guard | undefined
  readonly allowLabel?: string | undefined
}) {
  const [comment, setComment] = useState("")
  const decide = (decision: ApprovalDecision, allowForSession = false) => {
    const text = comment.trim()
    onDecide({
      decision,
      ...(text === "" ? {} : { comment: text }),
      ...(allowForSession ? { allowForSession: true as const } : {}),
    })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || pending) return
    if (modPressed(event, isMac())) {
      event.preventDefault()
      decide("allow")
      return
    }
    if (comment.trim() === "") return
    event.preventDefault()
    decide("deny")
  }

  const secret = guard === "secret"
  const noted = comment.trim() !== ""
  const denies = noted || lineComments > 0
  const denyText =
    lineComments > 0
      ? `Deny with ${plural(lineComments, "comment")}`
      : noted
        ? "Deny with note"
        : "Deny"
  const hinted = shortcuts && !noted
  const splits = guard === undefined && !denies

  return (
    <TrayFooter>
      <Input
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={lineComments === 0 ? "Or say what to do instead" : "Add a note"}
        aria-label="Note for the agent, sent if you deny"
        data-decide="comment"
        className="w-auto min-w-40 flex-1 border-0 bg-transparent px-2.75 focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="ml-auto flex items-center gap-1">
        <Button
          variant={secret || denies ? "default" : "muted"}
          size="sm"
          onClick={() => decide("deny")}
          disabled={pending}
          data-decide="deny"
          className={TRAY_BUTTON}
        >
          {denyText}
          {hinted && <TrayKey>D</TrayKey>}
        </Button>
        <div className="flex items-center">
          <Button
            variant={secret || denies ? "muted" : "default"}
            size="sm"
            onClick={() => decide("allow")}
            disabled={pending}
            data-decide="allow"
            className={cn(
              TRAY_BUTTON,
              splits && "rounded-r-none pr-2.5",
              secret && "text-destructive hover:text-destructive",
            )}
          >
            {secret
              ? (allowLabel ?? "Allow anyway")
              : guard === "always-asks"
                ? "Allow once"
                : "Allow"}
            {hinted && <TrayKey>A</TrayKey>}
          </Button>
          {splits && (
            <DropdownMenu>
              <Hint label="More ways to allow">
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    disabled={pending}
                    aria-label="More ways to allow"
                    className="h-8 rounded-l-none rounded-r-full border-l border-primary-foreground/20 pr-2 pl-1.5"
                  >
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
              </Hint>
              <DropdownMenuContent side="top" align="end" className="w-80 max-w-[calc(100vw-2rem)]">
                <DropdownMenuItem onSelect={() => decide("allow", true)}>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span>Always allow in this thread</span>
                    <span className="text-xs text-muted-foreground">
                      Stops asking about <span className="font-mono text-xs">{toolName}</span>
                    </span>
                  </span>
                </DropdownMenuItem>
                {rulePattern !== undefined && onAllowMatching !== undefined && (
                  <DropdownMenuItem onSelect={onAllowMatching}>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span>Always allow in this project</span>
                      <span className="text-xs text-muted-foreground">
                        Anything that matches{" "}
                        <span className="font-mono text-xs wrap-anywhere">{rulePattern}</span>
                      </span>
                    </span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </TrayFooter>
  )
}
