import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import type { McpServer, McpServerCheck } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { RefreshCw } from "lucide-react"
import { type ReactNode, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { failureMessage } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { mcpServerCheckAtom, signInMcpServerAtom, signOutMcpServerAtom } from "./atoms.ts"

const DOT = "size-1.5 shrink-0 rounded-full"
const QUIET_LINK = "h-auto p-0 text-xs text-muted-foreground hover:text-foreground"

const said = (check: McpServerCheck) => {
  switch (check._tag) {
    case "Connected":
      return check.tools === null
        ? "Connected"
        : `Connected, ${check.tools} ${check.tools === 1 ? "tool" : "tools"}`
    case "NeedsSignIn":
      return check.offered ? "Needs a sign-in" : "Needs a key"
    case "Failed":
      return check.reason
  }
}

/** A remote server is asked at once. A local one is a program, so it starts only on a click. */
export function McpServerStatus({ server }: { readonly server: McpServer }) {
  const [asked, setAsked] = useState(server.transport._tag !== "stdio")
  if (!asked) {
    return (
      <Button
        variant="link"
        size="xs"
        className={cn(QUIET_LINK, "self-start border-0")}
        onClick={() => setAsked(true)}
      >
        Check connection
      </Button>
    )
  }
  return <Status server={server} />
}

function Status({ server }: { readonly server: McpServer }) {
  const { name } = server
  const atom = mcpServerCheckAtom(name)
  const result = useAtomValue(atom)
  const again = useAtomRefresh(atom)
  if (AsyncResult.isInitial(result) || result.waiting) {
    return (
      <span role="status" className="flex h-5 items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn(DOT, "animate-pulse bg-muted-foreground")} aria-hidden="true" />
        Checking…
      </span>
    )
  }
  const check: McpServerCheck = AsyncResult.isSuccess(result)
    ? result.value
    : {
        _tag: "Failed",
        reason: failureMessage(AsyncResult.toExit(result)) ?? "It could not be checked.",
      }
  const fine = check._tag === "Connected"
  return (
    <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span
        role="status"
        className={cn(
          "flex min-w-0 items-center gap-1.5",
          fine ? "text-muted-foreground" : "text-warning",
        )}
      >
        <span className={cn(DOT, fine ? "bg-success" : "bg-warning")} aria-hidden="true" />
        <span className="min-w-0 break-words">{said(check)}</span>
      </span>
      <Hint label="Check again">
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-5 text-muted-foreground"
          aria-label={`Check ${name} again`}
          onClick={again}
        >
          <RefreshCw />
        </Button>
      </Hint>
      {check._tag === "NeedsSignIn" && check.offered && <SignIn name={name} />}
      {fine && server.signedIn === true && <SignOut name={name} />}
    </div>
  )
}

/** Goes away by itself: once the browser comes back, Humanity checks the server again. */
function SignIn({ name }: { readonly name: string }) {
  const { run, pending, error } = useAction(signInMcpServerAtom)
  const [page, setPage] = useState<string>()
  const signIn = async () => {
    const exit = await run({ payload: { name } })
    if (Exit.isFailure(exit)) return
    setPage(exit.value)
    window.open(exit.value, "_blank", "noopener,noreferrer")
  }
  if (page !== undefined) {
    return (
      <span className="text-muted-foreground">
        Finish in your browser, or{" "}
        <a
          href={page}
          target="_blank"
          rel="noreferrer"
          className="text-file-ref underline-offset-4 hover:underline"
        >
          open the page again
        </a>
      </span>
    )
  }
  return (
    <>
      <Button
        variant="outline"
        size="xs"
        disabled={pending}
        aria-label={`Sign in to ${name}`}
        onClick={() => void signIn()}
      >
        Sign in
      </Button>
      <Problem>{error}</Problem>
    </>
  )
}

function SignOut({ name }: { readonly name: string }) {
  const { run, pending, error } = useAction(signOutMcpServerAtom)
  return (
    <>
      <Button
        variant="link"
        size="xs"
        className={cn(QUIET_LINK, "border-0")}
        disabled={pending}
        aria-label={`Sign out of ${name}`}
        onClick={() => void run({ payload: { name }, reactivityKeys: [keys.extensions] })}
      >
        Sign out
      </Button>
      <Problem>{error}</Problem>
    </>
  )
}

function Problem({ children }: { readonly children: ReactNode }) {
  return children === undefined ? null : (
    <span role="alert" className="text-destructive">
      {children}
    </span>
  )
}
