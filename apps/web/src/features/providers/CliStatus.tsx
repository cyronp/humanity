import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { AgentCli, BuiltInProvider } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpCircle, ExternalLink, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { Hint } from "@/components/Hint"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { describeCause } from "@/lib/errors"
import { agentCliAtom, cliProblem, updateAgentCliAtom, updatedKeys, updateOutcome } from "./cli.ts"

export interface CliUpdate {
  readonly cli: AgentCli | undefined
  readonly run: () => void
  readonly updating: boolean
  readonly outcome: string | undefined
  readonly error: string | undefined
}

export function useCliUpdate(provider: BuiltInProvider, onUpdated: () => void): CliUpdate {
  const result = useAtomValue(agentCliAtom(provider))
  const update = useAtomSet(updateAgentCliAtom, { mode: "promiseExit" })
  const [updating, setUpdating] = useState(false)
  const [outcome, setOutcome] = useState<string>()
  const [error, setError] = useState<string>()
  const cli = AsyncResult.isSuccess(result) ? result.value : undefined

  const run = async () => {
    const before = cli?.version ?? null
    setUpdating(true)
    setOutcome(undefined)
    setError(undefined)
    const exit = await update({ payload: { provider }, reactivityKeys: updatedKeys(provider) })
    setUpdating(false)
    if (Exit.isSuccess(exit)) {
      setOutcome(updateOutcome(before, exit.value.cli))
      onUpdated()
    } else setError(describeCause(exit.cause))
  }

  return { cli, run: () => void run(), updating, outcome, error }
}

function UpdateButton({
  update,
  prominent,
}: {
  readonly update: CliUpdate
  readonly prominent: boolean
}) {
  return (
    <Hint label={update.cli === undefined ? undefined : `Runs ${update.cli.updateCommand}`}>
      <Button
        variant={prominent ? "default" : "ghost"}
        size={prominent ? "sm" : "xs"}
        onClick={update.run}
        disabled={update.updating}
        className={cn(!prominent && "text-muted-foreground")}
      >
        {update.updating ? <Spinner /> : <ArrowUpCircle />}
        {update.updating ? "Updating…" : "Update"}
      </Button>
    </Hint>
  )
}

export function CliVersion({ update }: { readonly update: CliUpdate }) {
  const { cli } = update
  if (cli === undefined) return null
  if (cli.path === null) {
    return (
      <span className="flex items-center gap-1.5 text-warning">
        <TriangleAlert className="size-3.5" />
        Not installed
      </span>
    )
  }
  return (
    <span className={cn("flex items-center gap-1.5", cli.outdated && "text-warning")}>
      {cli.outdated && <TriangleAlert className="size-3.5" />}
      {cli.version === null ? "CLI version unknown" : `CLI v${cli.version}`}
      {!cli.outdated && <UpdateButton update={update} prominent={false} />}
    </span>
  )
}

export function CliNotice({ update }: { readonly update: CliUpdate }) {
  const { cli } = update
  const problem = cli === undefined ? undefined : cliProblem(cli)
  return (
    <>
      {cli !== undefined && problem !== undefined && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-warning/10 px-3 py-2 text-2sm smooth-12"
        >
          <TriangleAlert className="size-4 shrink-0 text-warning" />
          <p className="min-w-0 flex-1">{problem}</p>
          {cli.path === null ? (
            <Button variant="outline" size="sm" asChild>
              <a href={cli.installUrl} target="_blank" rel="noreferrer">
                How to install
                <ExternalLink />
              </a>
            </Button>
          ) : (
            <UpdateButton update={update} prominent />
          )}
        </div>
      )}
      {update.outcome !== undefined && (
        <p className="text-2sm text-muted-foreground" aria-live="polite">
          {update.outcome}
        </p>
      )}
      {update.error !== undefined && (
        <ErrorNote title="The update did not finish" message={update.error} />
      )}
    </>
  )
}
