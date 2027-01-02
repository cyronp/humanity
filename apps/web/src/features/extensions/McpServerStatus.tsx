import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import type { McpServer, McpServerCheck } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { RefreshCw } from "lucide-react"
import { useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { cn } from "cn"
import { failureMessage } from "@/lib/errors"
import { mcpServerCheckAtom } from "./atoms.ts"

const DOT = "size-1.5 shrink-0 rounded-full"

const said = (check: McpServerCheck) => {
  switch (check._tag) {
    case "Connected":
      return check.tools === null
        ? "Connected"
        : `Connected, ${check.tools} ${check.tools === 1 ? "tool" : "tools"}`
    case "NeedsSignIn":
      return "Needs a sign-in or a key"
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
        className="h-auto self-start p-0 text-xs text-muted-foreground hover:text-foreground"
        onClick={() => setAsked(true)}
      >
        Check connection
      </Button>
    )
  }
  return <Status name={server.name} />
}

function Status({ name }: { readonly name: string }) {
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
    <span
      role="status"
      className={cn(
        "flex min-h-5 items-center gap-1.5 text-xs",
        fine ? "text-muted-foreground" : "text-warning",
      )}
    >
      <span className={cn(DOT, fine ? "bg-success" : "bg-warning")} aria-hidden="true" />
      <span className="min-w-0 break-words">{said(check)}</span>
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
    </span>
  )
}
