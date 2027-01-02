import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  ADDED_PROVIDER,
  type AgentProvider,
  type AgentSetup as Setup,
  type ExtraModel,
  launchOptionsProblem,
  MAX_EXTRA_MODELS,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Plus, Trash2 } from "lucide-react"
import { useId, useState } from "react"
import { CommitInput } from "@/components/CommitInput"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { VariablesEditor } from "@/components/VariablesEditor"
import { SettingsGroup, SettingsRow, SettingsRows } from "@/features/settings/SettingsLayout"
import { SettingsNote } from "@/features/settings/SettingsResults"
import { describeCause, failureMessage } from "@/lib/errors"
import { HumanityClient, keys } from "@/lib/rpc"
import { DEFAULT_MODEL, shortModelName } from "./models.ts"
import { useProviderModels } from "./useProviderModels.ts"
import { refreshProviderAccountsAtom } from "./accounts/atoms.ts"

const setupAtom = Atom.family((key: string) => {
  const [provider, agentId = null] = JSON.parse(key) as [AgentProvider, string | null]
  return HumanityClient.query(
    "AgentSetups.get",
    { provider, agentId },
    { reactivityKeys: [keys.agentSetup(key)] },
  )
})
const setSetupAtom = HumanityClient.mutation("AgentSetups.set")
const checkAgentsAtom = HumanityClient.mutation("AddedAgents.list")

const PLACEHOLDERS: Readonly<Partial<Record<AgentProvider, string>>> = {
  "claude-code": "--add-dir ../shared",
  codex: "-c model_provider=local",
}

interface Which {
  readonly provider: AgentProvider
  readonly agentId?: string | null
}

function useAgentSetup({ provider, agentId = null }: Which) {
  const key = JSON.stringify([provider, agentId])
  const result = useAtomValue(setupAtom(key))
  const save = useAtomSet(setSetupAtom, { mode: "promiseExit" })
  const check = useAtomSet(refreshProviderAccountsAtom, { mode: "promiseExit" })
  const checkAdded = useAtomSet(checkAgentsAtom, { mode: "promiseExit" })
  const setup = AsyncResult.isSuccess(result) ? result.value : undefined

  const change = async (next: Partial<Setup>) => {
    if (setup === undefined) return undefined
    const exit = await save({
      payload: { provider, agentId, setup: { ...setup, ...next } },
      reactivityKeys: [keys.agentSetup(key)],
    })
    if (Exit.isFailure(exit)) return failureMessage(exit)
    // It may be signed in now, or offer other models.
    const reactivityKeys = [keys.provider(provider)]
    void (provider === ADDED_PROVIDER
      ? checkAdded({ payload: { refresh: true }, reactivityKeys })
      : check({ payload: { provider, refresh: true }, reactivityKeys }))
    return undefined
  }

  return { key, result, setup, change }
}

/** The agent's own variables and models, added to what it finds by itself. */
export function AgentSetup({ provider, agentId = null }: Which) {
  const { key, result, setup, change } = useAgentSetup({ provider, agentId })
  if (AsyncResult.isFailure(result)) {
    return <ErrorNote title="The setup could not be read" message={describeCause(result.cause)} />
  }
  if (setup === undefined) return <Spinner />
  return (
    <>
      <SettingsGroup title="Environment">
        <SettingsNote>
          For this agent in every project. Stored in a file only you can read.
        </SettingsNote>
        <SettingsRows>
          <VariablesEditor
            key={key}
            variables={setup.variables}
            onSave={(variables) => change({ variables })}
          />
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup title="Extra models">
        <SettingsNote>
          Models it can run but does not list, such as a router's or a local one.
        </SettingsNote>
        <SettingsRows>
          <ExtraModels key={key} models={setup.models} onSave={(models) => change({ models })} />
        </SettingsRows>
      </SettingsGroup>
    </>
  )
}

const NO_BACKUP = "none"

/** Claude Code's only: the other agents have no such option. */
export function BackupModel() {
  const { setup, change } = useAgentSetup({ provider: "claude-code" })
  const { models } = useProviderModels()
  const labelId = useId()
  const [error, setError] = useState<string>()
  const value = setup?.backupModel ?? null
  // "Default" can be the very model that is down.
  const offered = models["claude-code"].filter((model) => model.value !== DEFAULT_MODEL)
  return (
    <SettingsRow
      label="Backup model"
      labelId={labelId}
      detail="Answers while the thread's model is overloaded or unavailable."
    >
      <Select
        value={value ?? NO_BACKUP}
        disabled={setup === undefined}
        onValueChange={(next) =>
          void change({ backupModel: next === NO_BACKUP ? null : next }).then(setError)
        }
      >
        <SelectTrigger className="w-64" aria-labelledby={labelId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_BACKUP}>None</SelectItem>
          {value !== null && !offered.some((model) => model.value === value) && (
            <SelectItem value={value} disabled>
              {value} (not offered)
            </SelectItem>
          )}
          {offered.map((model) => (
            <SelectItem key={model.value} value={model.value} title={model.description}>
              {shortModelName(model)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error !== undefined && <ErrorNote title="The backup was not saved" message={error} />}
    </SettingsRow>
  )
}

export function LaunchOptions({ provider, agentId = null }: Which) {
  const { setup, change } = useAgentSetup({ provider, agentId })
  const labelId = useId()
  const [error, setError] = useState<string>()
  const value = setup?.options ?? ""
  return (
    <SettingsRow
      label="Launch options"
      labelId={labelId}
      stacked
      detail="Added to its command the next time it starts."
    >
      <div className="flex flex-col gap-2">
        <CommitInput
          aria-labelledby={labelId}
          className="font-mono text-xs"
          placeholder={PLACEHOLDERS[provider]}
          value={value}
          disabled={setup === undefined}
          onCommit={(next) => {
            const problem = launchOptionsProblem(provider, next)
            if (problem !== undefined) setError(problem)
            else if (next !== value) void change({ options: next }).then(setError)
            else setError(undefined)
          }}
        />
        {error !== undefined && <ErrorNote title="The options were not saved" message={error} />}
      </div>
    </SettingsRow>
  )
}

function ExtraModels({
  models,
  onSave,
}: {
  readonly models: ReadonlyArray<ExtraModel>
  readonly onSave: (models: ReadonlyArray<ExtraModel>) => Promise<string | undefined>
}) {
  const [value, setValue] = useState("")
  const [name, setName] = useState("")
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const id = value.trim()

  const save = async (next: ReadonlyArray<ExtraModel>) => {
    setSaving(true)
    const failure = await onSave(next)
    setSaving(false)
    setError(failure)
    return failure === undefined
  }

  return (
    <div className="flex flex-col gap-1.5 py-2">
      <ul className="flex flex-col empty:hidden">
        {models.map((model) => (
          <li key={model.value} className="flex items-center gap-2 text-2sm">
            <span className="min-w-0 truncate">{model.name || model.value}</span>
            <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {model.name !== "" && model.value}
            </code>
            <IconButton
              variant="ghost"
              size="icon-sm"
              label={`Remove ${model.name || model.value}`}
              disabled={saving}
              onClick={() => void save(models.filter((each) => each.value !== model.value))}
            >
              <Trash2 />
            </IconButton>
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (id === "" || saving) return
          void save([...models, { value: id, name: name.trim() }]).then((saved) => {
            if (!saved) return
            setValue("")
            setName("")
          })
        }}
      >
        <Input
          aria-label="Model ID"
          placeholder="Model ID"
          value={value}
          maxLength={200}
          onChange={(event) => setValue(event.target.value)}
          className="min-w-0 flex-1 font-mono text-xs"
          spellCheck={false}
          autoComplete="off"
        />
        <Input
          aria-label="Name to show"
          placeholder="Name to show"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          className="w-2/5"
          autoComplete="off"
        />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={saving || id === "" || /\s/.test(id) || models.length >= MAX_EXTRA_MODELS}
        >
          <Plus />
          Add
        </Button>
      </form>
      {error !== undefined && <ErrorNote title="The model was not saved" message={error} />}
    </div>
  )
}
