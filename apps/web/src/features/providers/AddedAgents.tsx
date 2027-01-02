import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type AddedAgent,
  type AddedAgentSource,
  type ListedAgent,
  MAX_ADDED_AGENT_NAME,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpCircle, ChevronDown, Plus, RefreshCw } from "lucide-react"
import { type FormEvent, useId, useState } from "react"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { ErrorNote } from "@/components/ErrorNote"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent } from "@/components/ui/item"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { AgentSetup, LaunchOptions } from "@/features/providers/AgentSetup"
import { SignInTerminal } from "@/features/providers/accounts/SignInTerminal"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { useAgentSignIn } from "@/features/providers/useAgentSignIn"
import { LIST, LIST_ROW } from "@/features/extensions/styles"
import { rankMatches } from "@/features/palette/rank"
import { SETTINGS_HEADING } from "@/features/settings/SettingsResults"
import { describeCause, failureMessage } from "@/lib/errors"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"

const reactivityKeys = [keys.provider("acp")]

const addedAgentsAtom = HumanityClient.query(
  "AddedAgents.list",
  { refresh: false },
  { reactivityKeys },
)
const checkAgentsAtom = HumanityClient.mutation("AddedAgents.list")
const listedAgentsAtom = HumanityClient.query("AddedAgents.listed", undefined, { reactivityKeys })
const addAgentAtom = HumanityClient.mutation("AddedAgents.add")
const updateAgentAtom = HumanityClient.mutation("AddedAgents.update")
const removeAgentAtom = HumanityClient.mutation("AddedAgents.remove")

const ONLY_AUTO =
  "They can act without asking you, so they run only in Auto mode, and only in projects whose agent settings you trust."

/** What an agent's row says under its name. */
export const agentLine = ({ connection, version, signIns }: AddedAgent): string => {
  switch (connection._tag) {
    case "Connected":
      return version === null ? "Ready" : `Ready · ${version}`
    case "SignedOut":
      return signIns.length > 0
        ? "Not signed in"
        : "Not signed in. Sign in with its own command in a terminal, then check again."
    case "Unavailable":
      return connection.reason
  }
}

/** The agents the human added to the ones Humanity knows. */
export function AddedAgents() {
  const result = useAtomValue(addedAgentsAtom)
  const check = useAtomSet(checkAgentsAtom, { mode: "promiseExit" })
  const [checking, setChecking] = useState(false)
  const agents = AsyncResult.isSuccess(result) ? result.value : []

  const checkAgain = async () => {
    setChecking(true)
    await check({ payload: { refresh: true }, reactivityKeys })
    setChecking(false)
  }

  return (
    <section aria-label="Other agents" className="flex flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
          <h3 className={SETTINGS_HEADING}>Other agents</h3>
          <p className="text-2sm text-muted-foreground">Any agent that speaks ACP. {ONLY_AUTO}</p>
        </div>
        {agents.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => void checkAgain()} disabled={checking}>
            <RefreshCw className={cn(checking && "animate-spin")} />
            {checking ? "Checking…" : "Check again"}
          </Button>
        )}
        <AddAgent />
      </div>
      {AsyncResult.match(result, {
        onInitial: () => (
          <p className="flex items-center gap-2 py-4 text-2sm text-muted-foreground">
            <Spinner />
            Checking agents…
          </p>
        ),
        onFailure: ({ cause }) => (
          <div className="py-4">
            <ErrorNote title="Could not load the agents" message={describeCause(cause)} />
          </div>
        ),
        onSuccess: ({ value }) => (
          <ul className={cn(LIST, "pt-2")}>
            {value.map((agent) => (
              <AgentRow key={agent.id} agent={agent} onCheck={checkAgain} />
            ))}
          </ul>
        ),
      })}
    </section>
  )
}

function AgentRow({
  agent,
  onCheck,
}: {
  readonly agent: AddedAgent
  readonly onCheck: () => Promise<void>
}) {
  const signIn = useAgentSignIn(agent, onCheck)
  const update = useAction(updateAgentAtom)
  const remove = useAction(removeAgentAtom)
  return (
    <Item asChild className={LIST_ROW}>
      <li aria-label={agent.name}>
        <ProviderIcon provider="acp" model={agent.id} className="size-6 shrink-0" />
        <ItemContent className="min-w-0 gap-0.5">
          <span className="truncate font-medium">{agent.name}</span>
          <span
            className={cn(
              "text-xs whitespace-pre-wrap text-muted-foreground",
              agent.connection._tag === "Unavailable" && "text-destructive",
            )}
          >
            {signIn.waiting ? "Waiting for you to sign in, in your browser" : agentLine(agent)}
          </span>
          <code className="truncate text-xs text-muted-foreground">{agent.command}</code>
          {update.error !== undefined && (
            <ErrorNote title="It was not updated" message={update.error} />
          )}
          {signIn.error !== undefined && <ErrorNote title="Not signed in" message={signIn.error} />}
        </ItemContent>
        <ItemActions>
          {signIn.waiting ? (
            <Button variant="muted" size="sm" onClick={signIn.cancel}>
              <Spinner />
              Cancel
            </Button>
          ) : signIn.terminal !== undefined ? (
            <Button size="sm" onClick={() => void signIn.finish()}>
              Done
            </Button>
          ) : (
            <SignInButton agent={agent} onSignIn={(id) => void signIn.start(id)} />
          )}
          {agent.newer !== null && (
            <Button
              variant="outline"
              size="sm"
              disabled={update.pending}
              onClick={() => void update.run({ payload: { id: agent.id }, reactivityKeys })}
            >
              {update.pending ? <Spinner /> : <ArrowUpCircle />}
              {update.pending ? "Updating…" : `Update to ${agent.newer}`}
            </Button>
          )}
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" aria-label={`Set up ${agent.name}`}>
                Set up
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>Set up {agent.name}</DialogTitle>
              </DialogHeader>
              <div className="well settings-fields flex flex-col px-3.5 pt-1 pb-3.5 smooth-16">
                <LaunchOptions provider="acp" agentId={agent.id} />
                <AgentSetup provider="acp" agentId={agent.id} />
              </div>
            </DialogContent>
          </Dialog>
          <ConfirmRemove
            label={`Remove ${agent.name}`}
            title={`Remove ${agent.name}?`}
            description="Its threads stay readable, and can go on with another agent."
            onConfirm={async () => {
              const exit = await remove.run({ payload: { id: agent.id }, reactivityKeys })
              return Exit.isFailure(exit) ? failureMessage(exit) : undefined
            }}
          />
        </ItemActions>
        {signIn.terminal !== undefined && (
          <SignInTerminal info={signIn.terminal} className="basis-full" />
        )}
      </li>
    </Item>
  )
}

function SignInButton({
  agent: { name, signIns },
  onSignIn,
}: {
  readonly agent: AddedAgent
  readonly onSignIn: (id: string) => void
}) {
  const [only, ...more] = signIns
  if (only === undefined) return null
  const label = `Sign in to ${name}`
  if (more.length === 0) {
    return (
      <Button size="sm" aria-label={label} onClick={() => onSignIn(only.id)}>
        Sign in
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" aria-label={label}>
          Sign in
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-80">
        {signIns.map((way) => (
          <DropdownMenuItem key={way.id} onSelect={() => onSignIn(way.id)}>
            <span className="flex min-w-0 flex-col">
              <span>{way.name}</span>
              {way.description !== "" && (
                <span className="text-xs text-muted-foreground">{way.description}</span>
              )}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type Way = "list" | "command"

function AddAgent() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus />
          Add agent
        </Button>
      </DialogTrigger>
      <DialogContent>
        <AddAgentForm onAdded={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function AddAgentForm({ onAdded }: { readonly onAdded: () => void }) {
  const [way, setWay] = useState<Way>("list")
  const { run, pending, error, setError } = useAction(addAgentAtom)
  const [adding, setAdding] = useState<string>()

  const add = async (source: AddedAgentSource, named: string) => {
    setAdding(named)
    const exit = await run({ payload: { source }, reactivityKeys })
    setAdding(undefined)
    if (Exit.isSuccess(exit)) onAdded()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add an agent</DialogTitle>
        <DialogDescription>
          It can act without asking you, so it runs only in Auto mode.
        </DialogDescription>
      </DialogHeader>
      <div className="well settings-fields flex flex-col gap-4 p-3.5 smooth-16">
        <ToggleGroup
          type="single"
          aria-label="How to add it"
          className="w-full"
          value={way}
          disabled={pending}
          onValueChange={(next) => {
            if (next === "") return
            setWay(next === "command" ? "command" : "list")
            setError(undefined)
          }}
        >
          <ToggleGroupItem value="list" className="flex-1">
            From the public list
          </ToggleGroupItem>
          <ToggleGroupItem value="command" className="flex-1">
            By its command
          </ToggleGroupItem>
        </ToggleGroup>
        {way === "list" ? (
          <PublicList
            adding={adding}
            onAdd={(agent) => void add({ _tag: "Listed", id: agent.id }, agent.id)}
          />
        ) : (
          <CommandForm
            pending={pending}
            onAdd={(name, command) => void add({ _tag: "Command", name, command }, name)}
          />
        )}
        {error !== undefined && (
          <p role="alert" className="text-2sm whitespace-pre-wrap text-destructive">
            It was not added. {error}
          </p>
        )}
      </div>
      {way === "list" && (
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="muted">
              Cancel
            </Button>
          </DialogClose>
        </DialogFooter>
      )}
    </>
  )
}

function PublicList({
  adding,
  onAdd,
}: {
  readonly adding: string | undefined
  readonly onAdd: (agent: ListedAgent) => void
}) {
  const result = useAtomValue(listedAgentsAtom)
  const [search, setSearch] = useState("")
  const all = AsyncResult.isSuccess(result) ? result.value : []
  const shown =
    search.trim() === ""
      ? all
      : rankMatches(
          all,
          ({ name, description }) => ({ title: name, keywords: [description] }),
          search,
        )

  return (
    <>
      <Input
        aria-label="Search agents"
        placeholder="Search agents"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        autoComplete="off"
        autoFocus
      />
      {AsyncResult.isFailure(result) && (
        <ErrorNote title="The list did not load" message={describeCause(result.cause)} />
      )}
      {AsyncResult.isInitial(result) && (
        <p className="flex items-center gap-2 text-2sm text-muted-foreground">
          <Spinner />
          Loading the list…
        </p>
      )}
      {AsyncResult.isSuccess(result) && shown.length === 0 && (
        <p className="text-2sm text-muted-foreground">
          Not in the list. You can add it by its command.
        </p>
      )}
      <ScrollArea viewportClassName="max-h-[min(20rem,45svh)]">
        <ul className={cn(LIST, "pr-3")}>
          {shown.map((agent) => (
            <Item asChild key={agent.id} className={LIST_ROW}>
              <li aria-label={agent.name}>
                <ProviderIcon provider="acp" model={agent.id} className="size-5 shrink-0" />
                <ItemContent className="min-w-0 gap-0.5">
                  <span className="truncate font-medium">
                    {agent.name}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      {agent.version}
                    </span>
                  </span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {agent.description}
                  </span>
                </ItemContent>
                <ItemActions>
                  {agent.problem === null ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Add ${agent.name}`}
                      disabled={adding !== undefined}
                      onClick={() => onAdd(agent)}
                    >
                      {adding === agent.id && <Spinner />}
                      {adding === agent.id ? "Installing…" : "Add"}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{agent.problem}</span>
                  )}
                </ItemActions>
              </li>
            </Item>
          ))}
        </ul>
      </ScrollArea>
    </>
  )
}

function CommandForm({
  pending,
  onAdd,
}: {
  readonly pending: boolean
  readonly onAdd: (name: string, command: string) => void
}) {
  const nameId = useId()
  const commandId = useId()
  const [name, setName] = useState("")
  const [command, setCommand] = useState("")
  const incomplete = name.trim() === "" || command.trim() === ""

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!pending && !incomplete) onAdd(name, command)
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <LabeledField label="Name" htmlFor={nameId}>
        <Input
          id={nameId}
          autoFocus
          autoComplete="off"
          maxLength={MAX_ADDED_AGENT_NAME}
          placeholder="Goose"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </LabeledField>
      <LabeledField label="Command that starts it in ACP" htmlFor={commandId}>
        <Input
          id={commandId}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          placeholder="goose acp"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
        />
      </LabeledField>
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button type="button" variant="muted">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending || incomplete}>
          {pending && <Spinner />}
          {pending ? "Starting it…" : "Add agent"}
        </Button>
      </div>
    </form>
  )
}
