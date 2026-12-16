import { type ApprovalDecision, plural } from "@humanity/contracts"
import { Check, CheckCheck, ChevronDown, ListPlus, X } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { isMac, modPressed } from "@/lib/shortcuts"

export interface Verdict {
  readonly decision: ApprovalDecision
  readonly comment?: string
  readonly allowForSession?: true
}

export type Guard = "always-asks" | "secret"

const ON_PRIMARY =
  "ml-0.5 h-4 min-w-4 bg-primary-foreground/15 text-[10px] text-primary-foreground/80"
const ON_OUTLINE = "ml-0.5 h-4 min-w-4 bg-muted/60 text-[10px]"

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

  const denyText = lineComments === 0 ? "Deny" : `Deny with ${plural(lineComments, "comment")}`
  const secret = guard === "secret"

  return (
    <div className="flex flex-col gap-2">
      <Input
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={
          lineComments === 0
            ? "Or tell the agent what to do instead…"
            : `A note to go with your ${lineComments === 1 ? "line comment" : `${lineComments} line comments`}…`
        }
        aria-label="Note for the agent, sent if you deny"
        data-decide="comment"
        className="h-8 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="flex flex-wrap items-center gap-2">
        {guard !== undefined && (
          <span className="px-1 text-xs text-muted-foreground">
            {secret ? "Asks in every mode, Auto included" : "Can't be always-allowed"}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant={secret ? "default" : "outline"}
            size="sm"
            onClick={() => decide("deny")}
            disabled={pending}
            data-decide="deny"
          >
            <X />
            {denyText}
            {shortcuts && <Kbd className={secret ? ON_PRIMARY : ON_OUTLINE}>D</Kbd>}
          </Button>
          {secret ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => decide("allow")}
              disabled={pending}
              data-decide="allow"
              className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              {allowLabel ?? "Allow anyway"}
              {shortcuts && <Kbd className={ON_OUTLINE}>A</Kbd>}
            </Button>
          ) : guard === "always-asks" ? (
            <Button
              size="sm"
              onClick={() => decide("allow")}
              disabled={pending}
              data-decide="allow"
            >
              <Check />
              Allow once
              {shortcuts && <Kbd className={ON_PRIMARY}>A</Kbd>}
            </Button>
          ) : (
            <div className="flex items-center">
              <Button
                size="sm"
                onClick={() => decide("allow")}
                disabled={pending}
                data-decide="allow"
                className="rounded-r-none"
              >
                <Check />
                Allow
                {shortcuts && <Kbd className={ON_PRIMARY}>A</Kbd>}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    disabled={pending}
                    aria-label="More ways to allow"
                    className="rounded-l-none border-l border-primary-foreground/20 px-1.5"
                  >
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-64">
                  <DropdownMenuItem
                    onSelect={() => decide("allow", true)}
                    className="items-start gap-2.5 px-2.5 py-2"
                  >
                    <CheckCheck className="mt-0.5" />
                    <span className="flex flex-col gap-0.5">
                      <span className="font-medium">Always allow in this thread</span>
                      <span className="text-xs whitespace-nowrap text-muted-foreground">
                        Stop asking about <span className="font-mono">{toolName}</span> until it
                        ends
                      </span>
                    </span>
                  </DropdownMenuItem>
                  {rulePattern !== undefined && onAllowMatching !== undefined && (
                    <DropdownMenuItem
                      onSelect={onAllowMatching}
                      className="items-start gap-2.5 px-2.5 py-2"
                    >
                      <ListPlus className="mt-0.5" />
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium">
                          Allow matching <span className="font-mono">{rulePattern}</span> in this
                          project
                        </span>
                        <span className="text-xs whitespace-nowrap text-muted-foreground">
                          Adds a rule every thread of the project follows
                        </span>
                      </span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
