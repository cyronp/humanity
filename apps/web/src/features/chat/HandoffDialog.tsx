import { useAtomSet } from "@effect/atom-react"
import type { HandoffPreview, HandoffPreviewEntry, SessionId } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { Bot, Info, type LucideIcon, User } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ScrollArea } from "@/components/ui/scroll-area"
import { handoffPreviewAtom, trimHandoffAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { changedExclusions, excludedOf, toggledExclusion } from "./handoffTrim.ts"
import { formatTokens, handoffWeight, type HandoffWeight } from "./providerSwitch.ts"

const KIND: Record<
  HandoffPreviewEntry["kind"],
  { readonly icon: LucideIcon; readonly label: string }
> = {
  human: { icon: User, label: "You" },
  agent: { icon: Bot, label: "Agent" },
  event: { icon: Info, label: "Humanity" },
}

const WEIGHT_CLASS: Record<HandoffWeight, string> = {
  light: "text-muted-foreground",
  medium: "text-warning",
  heavy: "text-destructive",
}

const SPEAKER = /^(Human|Agent \([^)]*\)|Humanity): /

export function HandoffDialog({
  sessionId,
  target,
  open,
  onClose,
}: {
  readonly sessionId: SessionId
  readonly target: string
  readonly open: boolean
  readonly onClose: () => void
}) {
  const load = useAtomSet(handoffPreviewAtom, { mode: "promiseExit" })
  const trim = useAtomSet(trimHandoffAtom, { mode: "promiseExit" })
  const [preview, setPreview] = useState<HandoffPreview | null>()
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set())
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!open) return
    let current = true
    void load({ payload: { sessionId } }).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) {
        setError(describeCause(exit.cause))
        return
      }
      setPreview(exit.value)
      setExcluded(excludedOf(exit.value))
    })
    return () => {
      current = false
    }
  }, [load, open, sessionId])

  const changed = preview != null && changedExclusions(preview, excluded)

  const apply = async () => {
    setPending(true)
    setError(undefined)
    const exit = await trim({ payload: { sessionId, excluded: [...excluded] } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    setPreview(exit.value)
    setExcluded(excludedOf(exit.value))
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Context for {target}</DialogTitle>
          <DialogDescription>
            What the agent reads in front of your next message. Untick an entry to leave it out; the
            agent is told it was left out by you.
          </DialogDescription>
        </DialogHeader>
        {preview === undefined ? (
          error === undefined && (
            <div className="well flex items-center gap-2 px-3.5 py-3 text-2sm text-muted-foreground smooth-16">
              <Spinner /> Building the handoff…
            </div>
          )
        ) : preview === null ? (
          <p className="well px-3.5 py-3 text-2sm text-muted-foreground smooth-16">
            Nothing waits to be handed off: the agent already has it.
          </p>
        ) : (
          <HandoffBody
            preview={preview}
            excluded={excluded}
            onToggle={(index) => setExcluded((current) => toggledExclusion(current, index))}
          />
        )}
        {error !== undefined && (
          <p role="alert" className="px-2.5 pt-2 pb-1 text-2sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="muted" onClick={onClose}>
            Close
          </Button>
          {preview?.editable === true && (
            <Button disabled={!changed || pending} onClick={() => void apply()}>
              {pending && <Spinner />}
              Apply
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function HandoffBody({
  preview,
  excluded,
  onToggle,
}: {
  readonly preview: HandoffPreview
  readonly excluded: ReadonlySet<number>
  readonly onToggle: (index: number) => void
}) {
  const [view, setView] = useState<"entries" | "text">(preview.editable ? "entries" : "text")
  const summary = [
    `${preview.included} in full`,
    ...(preview.omitted > 0 ? [`${preview.omitted} for the agent to read when it needs them`] : []),
    ...(preview.cut > 0 ? [`${preview.cut} left out by you`] : []),
  ].join(" · ")
  return (
    <>
      <div className="settings-fields flex flex-wrap items-center justify-between gap-2 pr-2.5 pb-2 pl-1.5">
        {preview.editable ? (
          <ToggleGroup
            type="single"
            aria-label="Show"
            value={view}
            onValueChange={(value) =>
              value !== "" && setView(value === "text" ? "text" : "entries")
            }
          >
            <ToggleGroupItem value="entries">Entries</ToggleGroupItem>
            <ToggleGroupItem value="text">As the agent reads it</ToggleGroupItem>
          </ToggleGroup>
        ) : (
          <span className="pl-1 text-xs text-muted-foreground">
            This handoff came from a rewind or a fork, so it can be read but not changed.
          </span>
        )}
        <span
          className={cn("text-xs tabular-nums", WEIGHT_CLASS[handoffWeight(preview.tokens)])}
          title={preview.editable ? summary : undefined}
        >
          ~{formatTokens(preview.tokens)} tokens
        </span>
      </div>
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-1">
        {view === "entries" ? (
          <ul>
            {preview.entries.map((entry) => (
              <HandoffEntryRow
                key={entry.index}
                entry={entry}
                included={!excluded.has(entry.index)}
                onToggle={() => onToggle(entry.index)}
              />
            ))}
          </ul>
        ) : (
          <pre className="px-2.5 py-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
            {preview.text}
          </pre>
        )}
      </ScrollArea>
    </>
  )
}

function HandoffEntryRow({
  entry,
  included,
  onToggle,
}: {
  readonly entry: HandoffPreviewEntry
  readonly included: boolean
  readonly onToggle: () => void
}) {
  const kind = KIND[entry.kind]
  const id = `handoff-entry-${entry.index}`
  return (
    <li className="flex items-start gap-2.5 px-2.5 py-2">
      <Checkbox id={id} checked={included} onCheckedChange={onToggle} className="mt-0.5" />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <kind.icon className="size-3.5" aria-hidden />
          <span>
            #{entry.index} {kind.label}
          </span>
          {included && entry.state === "omitted" && (
            <span>· left for the agent to read when it needs it</span>
          )}
        </span>
        <span
          className={cn(
            "line-clamp-3 text-2sm whitespace-pre-wrap wrap-anywhere",
            !included && "text-muted-foreground line-through",
          )}
        >
          {entry.text.replace(SPEAKER, "")}
        </span>
      </label>
    </li>
  )
}
