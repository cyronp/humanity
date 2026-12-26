import { useAtomSet } from "@effect/atom-react"
import { type CommandHistoryEntry, plural, type TerminalOwner } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { History } from "lucide-react"
import { useEffect, useState } from "react"
import { InlineError } from "@/components/InlineError"
import {
  COMMAND_SURFACE,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { describeCause } from "@/lib/errors"
import { formatTimeAgo } from "@/lib/elapsed"
import { commandHistoryAtom } from "./atoms.ts"

const SEARCH_DELAY_MS = 150

type Loaded =
  | { readonly query: string; readonly entries: ReadonlyArray<CommandHistoryEntry> }
  | { readonly query: string; readonly error: string }

export function CommandHistoryDialog({
  owner,
  open,
  onOpenChange,
  onPick,
  pickLabel,
}: {
  readonly owner: TerminalOwner
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onPick: (command: string) => void
  readonly pickLabel: string
}) {
  const load = useAtomSet(commandHistoryAtom, { mode: "promiseExit" })
  const [query, setQuery] = useState("")
  const [loaded, setLoaded] = useState<Loaded>()
  const ownerJson = JSON.stringify(owner)

  useEffect(() => {
    if (!open) return
    let current = true
    const timer = setTimeout(() => {
      void load({ payload: { owner: JSON.parse(ownerJson) as TerminalOwner, query } }).then(
        (exit) => {
          if (!current) return
          setLoaded(
            Exit.isSuccess(exit)
              ? { query, entries: exit.value }
              : { query, error: describeCause(exit.cause) },
          )
        },
      )
    }, SEARCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [load, open, ownerJson, query])

  const change = (next: boolean) => {
    if (!next) {
      setQuery("")
      setLoaded(undefined)
    }
    onOpenChange(next)
  }

  const stale = loaded !== undefined && loaded.query !== query

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className={cn("sm:max-w-2xl", COMMAND_SURFACE)}>
        <DialogHeader className="px-3 pt-2.5 pb-1">
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4 text-muted-foreground" />
            Command history
          </DialogTitle>
          <DialogDescription>
            {owner._tag === "Home"
              ? "Commands run in your own terminals, newest first."
              : "Commands run in this project's terminals and its threads', newest first."}{" "}
            Secrets are masked, and a command that starts with a space is not kept.
          </DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Search the commands…" />
          <CommandList className={cn("max-h-[min(26rem,60vh)]", stale && "opacity-60")}>
            {loaded === undefined ? (
              <div className="flex items-center gap-2 px-2.5 py-2 text-2sm text-muted-foreground">
                <Spinner /> Reading the history…
              </div>
            ) : "error" in loaded ? (
              <InlineError className="px-2.5 py-2 text-2sm">{loaded.error}</InlineError>
            ) : (
              <>
                <CommandEmpty>
                  {loaded.query === ""
                    ? "No commands yet. Shell integration records them as they run."
                    : "No command matches."}
                </CommandEmpty>
                <CommandGroup>
                  {loaded.entries.map((entry) => (
                    <CommandItem
                      key={entry.command}
                      value={entry.command}
                      onSelect={() => {
                        onPick(entry.command)
                        change(false)
                      }}
                      className="items-start"
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <code className="truncate font-mono text-xs">{entry.command}</code>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span>{formatTimeAgo(entry.lastRunAt)}</span>
                          {entry.runs > 1 && <span>{plural(entry.runs, "run")}</span>}
                          {entry.lastExitCode !== null && entry.lastExitCode !== 0 && (
                            <span className="text-destructive">exit {entry.lastExitCode}</span>
                          )}
                          {entry.sessionTitle !== null && (
                            <span className="min-w-0 truncate">in {entry.sessionTitle}</span>
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 self-center text-xs text-muted-foreground opacity-0 group-data-[selected=true]/command-item:opacity-100 in-data-[selected=true]:opacity-100">
                        {pickLabel}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
