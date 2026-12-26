import { CLI_LIVE_PROVIDERS, PROVIDER_NAMES, type Session } from "@humanity/contracts"
import { Exit } from "effect"
import { RefreshCw, SquareTerminal, Undo2 } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { NARROW_HIDDEN, ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { openTerminalDock, showTerminal } from "@/features/terminal/showTerminal"
import { useAction } from "@/lib/useAction"
import { handToCliAtom, syncFromCliAtom, takeBackFromCliAtom } from "./atoms.ts"

export function CliRow({ session }: { readonly session: Session }) {
  const handOver = useAction(handToCliAtom)
  const sync = useAction(syncFromCliAtom)
  const takeBack = useAction(takeBackFromCliAtom)

  const name = `${PROVIDER_NAMES[session.provider]} CLI`
  const live = CLI_LIVE_PROVIDERS.includes(session.provider)
  const payload = { payload: { sessionId: session.id } }
  const show = async () => {
    openTerminalDock(session.id)
    const exit = await handOver.run(payload)
    if (Exit.isSuccess(exit)) showTerminal(session.id, exit.value.id)
  }

  return (
    <>
      <ShelfRow
        role="group"
        label={`In the ${name}`}
        icon={<ProviderIcon provider={session.provider} className="size-3.5" />}
        title={`In the ${name}`}
      >
        <Button
          type="button"
          size="xs"
          variant="muted"
          aria-label="Terminal"
          disabled={handOver.pending}
          onClick={() => void show()}
        >
          <SquareTerminal />
          <span className={NARROW_HIDDEN}>Terminal</span>
        </Button>
        <IconButton
          type="button"
          size="icon-xs"
          variant="muted"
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
          variant="outline"
          disabled={takeBack.pending}
          onClick={() => void takeBack.run(payload)}
        >
          <Undo2 className={NARROW_HIDDEN} />
          Back to Humanity
        </Button>
      </ShelfRow>
      <ShelfError
        title="The CLI did not answer."
        message={handOver.error ?? sync.error ?? takeBack.error}
        onDismiss={() => {
          handOver.setError(undefined)
          sync.setError(undefined)
          takeBack.setError(undefined)
        }}
      />
    </>
  )
}
