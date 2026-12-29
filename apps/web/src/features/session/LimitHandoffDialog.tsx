import { useAtomSet } from "@effect/atom-react"
import {
  type HandoffDestination,
  type LimitHandoff,
  PROVIDER_NAMES,
  type Session,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { type FormEvent, useEffect, useId, useState } from "react"
import { Choice } from "@/components/Choice"
import { InlineError } from "@/components/InlineError"
import { LabeledField } from "@/components/LabeledField"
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
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toggledExclusion } from "@/features/chat/handoffTrim"
import { shortModelName } from "@/features/providers/models"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { describeCause } from "@/lib/errors"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { formatTokens } from "./usage.ts"

const prepareAtom = HumanityClient.mutation("LimitHandoff.prepare")
const confirmAtom = HumanityClient.mutation("LimitHandoff.confirm")

const NONE: ReadonlySet<number> = new Set()

const keyOf = (destination: HandoffDestination) =>
  [destination.provider, destination.accountId, destination.model ?? ""].join("|")

export function LimitHandoffDialog({
  session,
  open,
  onOpenChange,
}: {
  readonly session: Session
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Continue somewhere else</DialogTitle>
          <DialogDescription>
            {PROVIDER_NAMES[session.provider]}&apos;s plan is used up. This is what the next agent
            would get. Nothing leaves until you confirm.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <Review sessionId={session.id} session={session} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Review({
  sessionId,
  session,
  onDone,
}: {
  readonly sessionId: SessionId
  readonly session: Session
  readonly onDone: () => void
}) {
  const id = useId()
  const load = useAtomSet(prepareAtom, { mode: "promiseExit" })
  const confirm = useAction(confirmAtom)
  const { models } = useProviderModels()
  const [work, setWork] = useState<LimitHandoff>()
  const [chosen, setChosen] = useState<HandoffDestination>()
  const [excluded, setExcluded] = useState(NONE)
  const [message, setMessage] = useState<string>()
  const [keepRetries, setKeepRetries] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    void load({
      payload: {
        sessionId,
        excluded: [...excluded],
        ...(chosen === undefined
          ? {}
          : {
              destination: {
                provider: chosen.provider,
                model: chosen.model,
                accountId: chosen.accountId,
              },
            }),
      },
    }).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
      setError(undefined)
      setWork(exit.value)
    })
    return () => {
      current = false
    }
  }, [load, sessionId, chosen, excluded])

  if (work === undefined) {
    return error === undefined ? (
      <p className="well flex items-center gap-2 px-3.5 py-3 text-2sm text-muted-foreground smooth-16">
        <Spinner /> Gathering what is left to do…
      </p>
    ) : (
      <InlineError className="px-3 pb-3">{error}</InlineError>
    )
  }
  const destination = chosen ?? work.destination
  const nameOf = (each: HandoffDestination) => {
    const model = models[each.provider].find((one) => one.value === each.model)
    return [
      PROVIDER_NAMES[each.provider],
      each.accountName,
      model === undefined ? (each.model ?? undefined) : shortModelName(model),
      each.quotaUsed === null ? "limits unknown" : `${Math.round(each.quotaUsed)}% used`,
    ]
      .filter((part) => part !== undefined && part !== "")
      .join(" · ")
  }
  if (destination === null) {
    return (
      <>
        <p className="well px-3.5 py-3 text-2sm text-muted-foreground smooth-16">
          No other account with quota left is signed in. Sign in to one under Settings, Providers,
          or wait for the reset.
        </p>
        <DialogFooter>
          <Button variant="muted" onClick={onDone}>
            Close
          </Button>
        </DialogFooter>
      </>
    )
  }
  const text = message ?? work.message
  const { preview, retries } = work

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (text.trim() === "") return setError("Write what the next agent should do.")
    const exit = await confirm.run({
      payload: {
        sessionId,
        provider: destination.provider,
        model: destination.model,
        accountId: destination.accountId,
        message: text,
        excluded: [...excluded],
        retries: keepRetries ? [] : retries,
      },
      reactivityKeys: [keys.sessions(session.projectId)],
    })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
        <div className="flex flex-col gap-4">
          <LabeledField label="Continue with" htmlFor={`${id}-to`}>
            <Choice
              id={`${id}-to`}
              className="w-full"
              value={keyOf(destination)}
              onChange={(next) => setChosen(work.destinations.find((each) => keyOf(each) === next))}
              options={work.destinations.map((each) => ({
                value: keyOf(each),
                label: nameOf(each),
              }))}
            />
          </LabeledField>
          <LabeledField
            label="Your message to it"
            htmlFor={`${id}-message`}
            hint="Sent once, when you confirm. Permissions stay as they are in this thread."
          >
            <Textarea
              id={`${id}-message`}
              rows={9}
              value={text}
              onChange={(event) => setMessage(event.target.value)}
            />
          </LabeledField>
          {preview !== null && (
            <fieldset className="flex flex-col">
              <legend className="pb-1 text-sm font-medium">
                The conversation so far, ~{formatTokens(preview.tokens)} tokens
              </legend>
              {!preview.editable && (
                <p className="text-2sm text-muted-foreground">
                  It came from a rewind or a fork, so it goes as it is.
                </p>
              )}
              {preview.entries.map((entry) => (
                <div key={entry.index} className="flex items-start gap-2.5 py-1.5">
                  <Checkbox
                    id={`${id}-${entry.index}`}
                    className="mt-0.5"
                    checked={!excluded.has(entry.index)}
                    onCheckedChange={() =>
                      setExcluded((current) => toggledExclusion(current, entry.index))
                    }
                  />
                  <label
                    htmlFor={`${id}-${entry.index}`}
                    className={cn(
                      "line-clamp-2 min-w-0 flex-1 text-2sm wrap-anywhere",
                      excluded.has(entry.index) && "text-muted-foreground line-through",
                    )}
                  >
                    {entry.text}
                  </label>
                </div>
              ))}
            </fieldset>
          )}
          {retries.length > 0 && (
            <label className="flex items-start gap-2 text-2sm">
              <Checkbox
                className="mt-0.5"
                checked={!keepRetries}
                onCheckedChange={(checked) => setKeepRetries(checked !== true)}
              />
              <span>
                Drop the {retries.length === 1 ? "message" : `${retries.length} messages`} waiting
                for the reset, so nothing is asked twice
              </span>
            </label>
          )}
        </div>
      </ScrollArea>
      {(confirm.error ?? error) !== undefined && (
        <InlineError className="px-3 pt-2">{confirm.error ?? error}</InlineError>
      )}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={confirm.pending}>
          {confirm.pending && <Spinner />}
          Send to {PROVIDER_NAMES[destination.provider]}
        </Button>
      </DialogFooter>
    </form>
  )
}
