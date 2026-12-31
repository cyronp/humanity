import { MAX_SECRET_LENGTH, type PendingConfirmation, type SetupCall } from "@humanity/contracts"
import { ArrowUpRight } from "lucide-react"
import { type ReactNode, type SubmitEvent, useId, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { decideConfirmationAtom } from "@/features/session/atoms"
import { useAction } from "@/lib/useAction"
import { TRAY_BUTTON, Tray, TrayFooter, TrayHeader, TrayWell } from "./Tray.tsx"

const field = (input: unknown, name: string): string | undefined => {
  const value =
    typeof input === "object" && input !== null
      ? (input as Readonly<Record<string, unknown>>)[name]
      : undefined
  return typeof value === "string" ? value : undefined
}

export function SecretPanel({
  confirmation,
  call,
  pager,
  shelf,
}: {
  readonly confirmation: PendingConfirmation
  readonly call: SetupCall
  readonly pager?: ReactNode
  readonly shelf?: ReactNode
}) {
  const { run: decide, error, pending } = useAction(decideConfirmationAtom)
  const [value, setValue] = useState("")
  const inputId = useId()
  const url = field(confirmation.input, "url")
  const empty = value.trim() === ""

  const give = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (empty || pending) return
    const secret = value
    setValue("")
    void decide({ payload: { confirmationId: confirmation.id, decision: "allow", secret } })
  }

  return (
    <Tray shelf={shelf}>
      <form
        role="alertdialog"
        aria-label={call.asks}
        className="flex min-w-0 flex-col"
        data-confirmation-id={confirmation.id}
        onSubmit={give}
        autoComplete="off"
      >
        <TrayHeader
          title={<label htmlFor={inputId}>{call.about ?? "A secret"}</label>}
          detail={field(confirmation.input, "reason")}
        >
          {(url !== undefined || pager !== undefined) && (
            <div className="flex shrink-0 items-center gap-2">
              {url !== undefined && (
                <Button asChild variant="ghost" size="xs">
                  <a href={url} target="_blank" rel="noreferrer" title={url}>
                    {URL.parse(url)?.hostname ?? "Get it"}
                    <ArrowUpRight />
                  </a>
                </Button>
              )}
              {pager}
            </div>
          )}
        </TrayHeader>
        <TrayWell>
          <Input
            id={inputId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={MAX_SECRET_LENGTH}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={pending}
            placeholder="Paste it here"
            className="h-11 rounded-none border-0 bg-transparent px-4.5 font-mono placeholder:font-sans focus-visible:ring-0 dark:bg-transparent"
          />
        </TrayWell>
        <TrayFooter>
          <p className="min-w-0 flex-1 px-2.5 text-xs text-muted-foreground">
            Kept in a file the agent can use, and deleted when it stops.
          </p>
          <Button
            type="button"
            variant="muted"
            size="sm"
            className={TRAY_BUTTON}
            disabled={pending}
            onClick={() =>
              void decide({ payload: { confirmationId: confirmation.id, decision: "deny" } })
            }
          >
            Don't give it
          </Button>
          <Button type="submit" size="sm" className={TRAY_BUTTON} disabled={empty || pending}>
            Give it
          </Button>
        </TrayFooter>
        {error !== undefined && <ErrorNote title="It was not sent" message={error} />}
      </form>
    </Tray>
  )
}
