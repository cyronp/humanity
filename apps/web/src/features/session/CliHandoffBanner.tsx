import { CLI_LIVE_PROVIDERS, PROVIDER_NAMES, type Session } from "@humanity/contracts"
import { Exit } from "effect"
import { RefreshCw, SquareTerminal, Undo2 } from "lucide-react"
import { memo } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { openTerminalDock, showTerminal } from "@/features/terminal/showTerminal"
import { useAction } from "@/lib/useAction"
import { handToCliAtom, syncFromCliAtom, takeBackFromCliAtom } from "./atoms.ts"

export const CliHandoffBanner = memo(function CliHandoffBanner({
  session,
}: {
  readonly session: Session
}) {
  const handOver = useAction(handToCliAtom)
  const sync = useAction(syncFromCliAtom)
  const takeBack = useAction(takeBackFromCliAtom)

  const name = `${PROVIDER_NAMES[session.provider]} CLI`
  const live = CLI_LIVE_PROVIDERS.includes(session.provider)
  const payload = { payload: { sessionId: session.id } }
  const show = async () => {
    openTerminalDock()
    const exit = await handOver.run(payload)
    if (Exit.isSuccess(exit)) showTerminal(exit.value.id)
  }
  const error = handOver.error ?? sync.error ?? takeBack.error

  return (
    <div
      className="flex flex-col rounded-t-2xl border border-b-0 border-border/60 bg-card"
      aria-label={`In the ${name}`}
    >
      <div className="flex min-w-0 items-center gap-2 py-1.5 pr-1.5 pl-3">
        <ProviderIcon provider={session.provider} className="size-3.5" />
        <span className="min-w-0 truncate text-xs font-medium">In the {name}</span>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={handOver.pending}
            onClick={() => void show()}
          >
            <SquareTerminal />
            Terminal
          </Button>
          <IconButton
            type="button"
            size="icon-xs"
            variant="ghost"
            label="Sync"
            tooltip={
              live
                ? "Its turns show here as they happen. Sync reads them now."
                : "Bring the CLI's turns here"
            }
            disabled={sync.pending}
            onClick={() => void sync.run(payload)}
          >
            <RefreshCw className={sync.pending ? "animate-spin" : undefined} />
          </IconButton>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={takeBack.pending}
            onClick={() => void takeBack.run(payload)}
          >
            <Undo2 />
            Back to Humanity
          </Button>
        </div>
      </div>
      {error !== undefined && <p className="px-3 pb-1.5 text-xs text-destructive">{error}</p>}
    </div>
  )
})
