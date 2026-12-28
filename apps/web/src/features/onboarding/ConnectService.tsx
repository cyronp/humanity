import { type FormEvent, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"

export function ConnectService({
  name,
  placeholder,
  problem,
  onSave,
}: {
  readonly name: string
  readonly placeholder: string
  readonly problem: string | null
  readonly onSave: (token: string) => Promise<string | undefined>
}) {
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const shown = error ?? problem

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = token.trim()
    if (value === "" || busy) return
    setBusy(true)
    setError(await onSave(value))
    setBusy(false)
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col">
      <div className="flex min-h-11 items-center gap-2 pr-1.5 pl-3.5">
        <input
          type="password"
          value={token}
          onChange={(event) => {
            setToken(event.target.value)
            setError(undefined)
          }}
          placeholder={placeholder}
          aria-label={`${name} access token`}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          className="h-9 min-w-0 flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-muted-foreground"
        />
        <Button
          type="submit"
          variant="secondary"
          className="rounded-xl px-3 text-2sm"
          disabled={busy || token.trim() === ""}
        >
          {busy ? "Checking…" : "Connect"}
        </Button>
      </div>
      <div className="px-3.5 pb-3">
        {shown === null ? (
          <p className="text-xs text-muted-foreground">
            Paste an access token. Already signed in to the {name} CLI? It connects on its own.
          </p>
        ) : (
          <InlineError className="text-xs">{shown}</InlineError>
        )}
      </div>
    </form>
  )
}
