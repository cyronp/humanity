import { useAtomValue } from "@effect/atom-react"
import { cn } from "cn"
import { DEFAULT_ACCOUNT, type ReasoningEffort } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronRight, Pin, Star, TriangleAlert } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react"
import {
  COMMAND_SURFACE,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import { RowToggle } from "@/components/RowToggle"
import { InputGroupButton } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ComposerMenuAnchor } from "@/features/chat/ComposerMenuAnchor"
import { COMPOSER_MENU_GAP } from "@/features/chat/composerMenu"
import { NARROW_HIDDEN } from "@/features/chat/ComposerShelf"
import { usePinnedDefaults } from "@/features/home/pinnedDefaults"
import { isMac } from "@/lib/shortcuts"
import { readStoredJson, writeStoredJson } from "@/lib/storage"
import { DEFAULT_EFFORT, effortLabel, effortOptionsFor, effortTone } from "./effort.ts"
import {
  DEFAULT_MODEL,
  type ModelChoice,
  modelKey,
  offeredProviders,
  type PickerModel,
  shortModelName,
} from "./models.ts"
import { agentCliAtom, cliProblem } from "./cli.ts"
import { type PickerAccount, useProviderAccounts, useProviderModels } from "./useProviderModels.ts"
import { PROVIDERS, type ProviderId, ProviderIcon } from "./ProviderIcon.tsx"

const SHORTCUT_PREFIX = isMac() ? "⌥" : "Alt+"

const FAVORITES_KEY = "humanity.favoriteModels"

const readFavorites = (): ReadonlyArray<string> => {
  const parsed = readStoredJson(FAVORITES_KEY)
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === "string")
    : []
}

const useFavoriteModels = () => {
  const [favorites, setFavorites] = useState(readFavorites)
  const toggle = (value: string) =>
    setFavorites((current) => {
      const next = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value]
      writeStoredJson(FAVORITES_KEY, next)
      return next
    })
  return [favorites, toggle] as const
}

const sameModel = (choice: ModelChoice, model: Pick<PickerModel, "provider" | "value">) =>
  choice.provider === model.provider && (choice.model ?? DEFAULT_MODEL) === model.value

export interface CompareChoices {
  readonly others: ReadonlyArray<ModelChoice>
  readonly max: number
  readonly onOthersChange: (others: ReadonlyArray<ModelChoice>) => void
}

interface ModelPickerProps {
  readonly provider: ProviderId
  readonly value: string | null
  readonly onChange: (choice: ModelChoice) => void
  readonly effort: ReasoningEffort | null
  readonly onEffortChange: (effort: ReasoningEffort | null) => void
  readonly locked?: boolean
  readonly movesThread?: boolean
  readonly accountId?: string | undefined
  readonly disabled?: boolean
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly compare?: CompareChoices | undefined
}

export function ModelPicker(props: ModelPickerProps) {
  return props.movesThread === true ? (
    <ThreadModelPicker {...props} />
  ) : (
    <PickerBody {...props} accounts={undefined} />
  )
}

function ThreadModelPicker(props: ModelPickerProps) {
  const accounts = useProviderAccounts()
  return <PickerBody {...props} accounts={accounts} />
}

function PickerBody({
  provider,
  value,
  onChange,
  effort,
  onEffortChange,
  locked = false,
  movesThread = false,
  accountId = DEFAULT_ACCOUNT,
  disabled = false,
  open: openFromOutside,
  onOpenChange: tellOpen,
  compare,
  accounts,
}: ModelPickerProps & {
  readonly accounts: Readonly<Record<ProviderId, ReadonlyArray<PickerAccount>>> | undefined
}) {
  const { models: reported, connected, answered } = useProviderModels()
  const providers = offeredProviders(
    Object.keys(PROVIDERS) as Array<ProviderId>,
    provider,
    connected,
    locked,
  )
  const [chosenAccounts, setChosenAccounts] = useState<Partial<Record<ProviderId, string>>>({})
  const signedInAccounts = (id: ProviderId) =>
    (accounts?.[id] ?? []).filter((account) => account.connected)
  const accountFor = (id: ProviderId) =>
    chosenAccounts[id] ??
    (id === provider
      ? accountId
      : (signedInAccounts(id).find((account) => account.active)?.id ?? DEFAULT_ACCOUNT))
  const modelsOf = (id: ProviderId): ReadonlyArray<PickerModel> =>
    signedInAccounts(id).find((account) => account.id === accountFor(id))?.models ?? reported[id]
  const models = providers.flatMap((id) => modelsOf(id))
  const selected = value ?? DEFAULT_MODEL
  const isSelected = (model: PickerModel) =>
    model.provider === provider &&
    model.value === selected &&
    (accounts === undefined || accountFor(provider) === accountId)
  const current = modelsOf(provider).find(
    (model) => model.provider === provider && model.value === selected,
  )

  const [openInside, setOpenInside] = useState(false)
  const open = openFromOutside ?? openInside
  const setOpen = (next: boolean) => {
    setOpenInside(next)
    tellOpen?.(next)
  }
  const [legacyOpen, setLegacyOpen] = useState<ReadonlyArray<ProviderId>>([])
  const [search, setSearch] = useState("")
  const [highlighted, setHighlighted] = useState("")
  const [favorites, toggleFavorite] = useFavoriteModels()

  const searching = search.trim() !== ""
  const isFavorite = (model: PickerModel) => favorites.includes(modelKey(model))
  const starred = models.filter(isFavorite)
  const groups = providers.map((id) => {
    const unstarred = modelsOf(id).filter((model) => !isFavorite(model))
    const legacy = unstarred.filter((model) => model.legacy)
    const legacyShown = legacyOpen.includes(id)
    return {
      id,
      models: unstarred.filter((model) => !model.legacy),
      legacy,
      legacyShown,
    }
  })
  const rows = searching
    ? models
    : [
        ...starred,
        ...groups.flatMap((group) => [...group.models, ...(group.legacyShown ? group.legacy : [])]),
      ]

  const others = compare?.others ?? []
  const isOther = (model: PickerModel) => others.some((choice) => sameModel(choice, model))
  const additive = useRef(false)

  const choiceOf = (model: PickerModel): ModelChoice => ({
    provider: model.provider,
    model: model.value === DEFAULT_MODEL ? null : model.value,
    ...(accounts === undefined ? {} : { accountId: accountFor(model.provider) }),
  })

  const toggle = (compared: CompareChoices, model: PickerModel) => {
    if (isSelected(model)) {
      const [next, ...rest] = others
      if (next === undefined) return
      onChange(next)
      compared.onOthersChange(rest)
      return
    }
    if (isOther(model)) {
      compared.onOthersChange(others.filter((choice) => !sameModel(choice, model)))
      return
    }
    if (others.length + 1 >= compared.max) return
    compared.onOthersChange([...others, choiceOf(model)])
  }

  const choose = (model: PickerModel, add = false) => {
    if (add && compare !== undefined) {
      toggle(compare, model)
      return
    }
    onChange(choiceOf(model))
    if (others.length > 0) compare?.onOthersChange([])
    setOpen(false)
  }

  const nameOf = (choice: ModelChoice) => {
    const found = modelsOf(choice.provider).find((model) => sameModel(choice, model))
    return found === undefined ? (choice.model ?? DEFAULT_MODEL) : shortModelName(found)
  }
  const currentName = current === undefined ? selected : shortModelName(current)
  const runs: ReadonlyArray<StackedModel> = [
    { provider, name: currentName },
    ...others.map((choice) => ({ provider: choice.provider, name: nameOf(choice) })),
  ]
  const allNames = runs.map((run) => run.name).join(", ")
  const [tipOpen, setTipOpen] = useState(false)

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    setSearch("")
    if (next) {
      setLegacyOpen(current?.legacy ? [provider] : [])
      setChosenAccounts({})
      setHighlighted(current === undefined ? "" : modelKey(current))
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    additive.current = event.shiftKey
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1]
    if (!event.altKey || digit === undefined || searching) return
    const model = rows[Number(digit) - 1]
    if (model === undefined) return
    event.preventDefault()
    choose(model, event.shiftKey)
  }

  const row = (model: PickerModel) => {
    const index = rows.indexOf(model)
    return (
      <ModelRow
        key={modelKey(model)}
        model={model}
        selected={isSelected(model) || isOther(model)}
        favorite={isFavorite(model)}
        shortcut={searching || index >= 9 ? undefined : `${SHORTCUT_PREFIX}${index + 1}`}
        onSelect={() => choose(model, additive.current)}
        onToggleFavorite={() => toggleFavorite(modelKey(model))}
      />
    )
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip open={tipOpen && others.length > 0 && !open} onOpenChange={setTipOpen}>
        <PopoverTrigger asChild disabled={disabled}>
          <TooltipTrigger asChild>
            <InputGroupButton
              variant="muted"
              size="sm"
              className="max-w-64 min-w-0 shrink"
              aria-label={`${
                others.length === 0
                  ? `Model: ${current === undefined ? selected : current.displayName}`
                  : `Models: ${allNames}`
              }, reasoning: ${effortLabel(effort)}`}
            >
              {others.length === 0 ? (
                <ProviderIcon provider={provider} className="size-4" />
              ) : (
                <ModelStack runs={runs} />
              )}
              <span className="truncate text-2sm text-foreground">
                {others.length === 0 ? currentName : `${others.length + 1} models`}
              </span>
              {effort !== null && (
                <span className={cn("shrink-0 text-2sm text-muted-foreground", NARROW_HIDDEN)}>
                  {effortLabel(effort)}
                </span>
              )}
            </InputGroupButton>
          </TooltipTrigger>
        </PopoverTrigger>
        <TooltipContent side="top" align="end" className="flex flex-col items-start gap-1.5 py-2">
          <span className="text-muted-foreground">Runs on {runs.length} models</span>
          {runs.map((run, index) => (
            <span key={index} className="flex items-center gap-1.5">
              <ProviderIcon provider={run.provider} className="size-3.5" />
              {run.name}
            </span>
          ))}
        </TooltipContent>
      </Tooltip>
      <ComposerMenuAnchor />
      <PopoverContent
        side="top"
        align="end"
        sideOffset={COMPOSER_MENU_GAP}
        avoidCollisions={false}
        collisionPadding={8}
        aria-label="Choose a model"
        className={cn(
          "w-124 max-w-[min(calc(100vw-1rem),var(--radix-popover-content-available-width))]",
          COMMAND_SURFACE,
        )}
      >
        <Command
          value={highlighted}
          onValueChange={setHighlighted}
          shouldFilter={searching}
          onKeyDown={onKeyDown}
          onPointerDownCapture={(event) => {
            additive.current = event.shiftKey
          }}
        >
          <CommandInput value={search} onValueChange={setSearch} placeholder="Choose a model" />
          <CommandList
            className={
              compare === undefined
                ? "max-h-[min(20rem,calc(var(--radix-popover-content-available-height)-6rem))]"
                : "max-h-[min(20rem,calc(var(--radix-popover-content-available-height)-8rem))]"
            }
          >
            <CommandEmpty>No model matches.</CommandEmpty>
            {searching ? (
              models.map(row)
            ) : (
              <>
                {starred.length > 0 && (
                  <CommandGroup heading="Starred">{starred.map(row)}</CommandGroup>
                )}
                {groups.map((group) => (
                  <CommandGroup
                    key={group.id}
                    heading={
                      PROVIDERS[group.id].beta
                        ? `${PROVIDERS[group.id].name} (Beta)`
                        : PROVIDERS[group.id].name
                    }
                  >
                    {!locked && signedInAccounts(group.id).length > 1 && (
                      <AccountChooser
                        accounts={signedInAccounts(group.id)}
                        value={accountFor(group.id)}
                        current={group.id === provider ? accountId : undefined}
                        onChange={(id) =>
                          setChosenAccounts((chosen) => ({ ...chosen, [group.id]: id }))
                        }
                      />
                    )}
                    {movesThread &&
                      (group.id !== provider || accountFor(group.id) !== accountId) && (
                        <PickerNote>
                          Moves this thread to{" "}
                          {group.id === provider ? "this account" : PROVIDERS[group.id].name}. It
                          gets this conversation as context.
                        </PickerNote>
                      )}
                    <CliPickerNote provider={group.id} />
                    {answered[group.id] && !connected[group.id] && (
                      <PickerNote>
                        {PROVIDERS[group.id].name} is not signed in. Settings, under Providers,
                        shows how.
                      </PickerNote>
                    )}
                    {group.models.map(row)}
                    {group.legacy.length > 0 && (
                      <CommandItem
                        value={`legacy:${group.id}`}
                        check={false}
                        aria-expanded={group.legacyShown}
                        onSelect={() =>
                          setLegacyOpen((shown) =>
                            shown.includes(group.id)
                              ? shown.filter((id) => id !== group.id)
                              : [...shown, group.id],
                          )
                        }
                        className="text-muted-foreground"
                      >
                        <ChevronRight
                          className={cn("transition-transform", group.legacyShown && "rotate-90")}
                        />
                        <span className="flex-1">Legacy models</span>
                        <span className="text-xs">{group.legacy.length}</span>
                      </CommandItem>
                    )}
                    {group.legacyShown && group.legacy.map(row)}
                  </CommandGroup>
                ))}
                {movesThread && locked && (
                  <PickerNote>Other providers show here once the agent is idle.</PickerNote>
                )}
              </>
            )}
          </CommandList>
        </Command>
        <Reasoning model={current} effort={effort} onPick={onEffortChange} />
        {compare !== undefined && (
          <p className="px-3 pt-0.5 pb-1.5 text-xs text-muted-foreground" aria-live="polite">
            {others.length === 0
              ? "Shift+click to run this prompt on several models and compare them."
              : `${others.length + 1} models, each in a worktree of its own. Shift+click adds or removes one, up to ${compare.max}.`}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

interface StackedModel {
  readonly provider: ProviderId
  readonly name: string
}

const STACK_CUTOUT = "radial-gradient(circle 10px at 20px 50%, transparent 99%, #000 100%)"

function ModelStack({ runs }: { readonly runs: ReadonlyArray<StackedModel> }) {
  const shown = runs.length > 2 ? runs.slice(0, 1) : runs
  const items = shown.length + (runs.length > 2 ? 1 : 0)
  const cutout = (index: number) =>
    index < items - 1 ? { maskImage: STACK_CUTOUT, WebkitMaskImage: STACK_CUTOUT } : undefined
  return (
    <span aria-hidden className="flex shrink-0 items-center -space-x-1">
      {shown.map((run, index) => (
        <span key={index} className="flex size-4 shrink-0" style={cutout(index)}>
          <ProviderIcon provider={run.provider} className="size-4" />
        </span>
      ))}
      {runs.length > 2 && (
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-2xs leading-none font-medium text-muted-foreground tabular-nums">
          +{runs.length - 1}
        </span>
      )}
    </span>
  )
}

function Reasoning({
  model,
  effort,
  onPick,
}: {
  readonly model: PickerModel | undefined
  readonly effort: ReasoningEffort | null
  readonly onPick: (effort: ReasoningEffort | null) => void
}) {
  const pins = usePinnedDefaults()
  const options = effortOptionsFor(model?.efforts)
  const selected = effort ?? DEFAULT_EFFORT
  const offered = options.some((option) => option.value === selected)
  const pinned = pins.pinned.effort === selected
  if (model?.efforts?.length === 0) {
    return (
      <p className="flex h-9 items-center justify-between px-3 text-2sm text-muted-foreground">
        <span>Reasoning</span>
        <span>Not offered</span>
      </p>
    )
  }
  return (
    <div className="pt-1">
      <div className="flex flex-wrap items-center gap-x-1 pr-0.5 pl-3">
        <span className="text-2sm text-muted-foreground">Reasoning</span>
        <RowToggle
          label={
            pinned
              ? `Unpin ${effortLabel(effort)} as the default for new threads`
              : `Pin ${effortLabel(effort)} as the default for new threads`
          }
          pressed={pinned}
          disabled={!pins.ready}
          onToggle={() => void pins.toggle("effort", selected)}
        >
          <Pin className={cn("size-3.5", pinned && "fill-current")} />
        </RowToggle>

        <Pills
          label="Reasoning effort"
          options={options.map((option) => ({
            value: option.value,
            label: option.label,
            title: option.description,
            tone: effortTone(option.value === DEFAULT_EFFORT ? null : option.value),
          }))}
          value={selected}
          onChange={(next) => onPick(next === DEFAULT_EFFORT ? null : next)}
          className="ml-auto flex-wrap"
        />
      </div>
      {!offered && (
        <p className="px-3 py-1 text-xs text-muted-foreground">
          {effortLabel(effort)} is not one of this model&apos;s levels.
        </p>
      )}
      {pins.error !== undefined && (
        <InlineError className="px-3 py-1 text-xs">
          The default was not changed: {pins.error}
        </InlineError>
      )}
    </div>
  )
}

function PickerNote({ children }: { readonly children: ReactNode }) {
  return <p className="px-2.5 pb-1.5 text-xs text-muted-foreground">{children}</p>
}

function AccountChooser({
  accounts,
  value,
  current,
  onChange,
}: {
  readonly accounts: ReadonlyArray<PickerAccount>
  readonly value: string
  readonly current: string | undefined
  readonly onChange: (accountId: string) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Account"
      className="flex flex-wrap items-center gap-1 px-1.5 pb-1"
      onKeyDown={(event) => {
        if (event.key === "Enter") event.stopPropagation()
      }}
    >
      <span className="px-1 text-xs text-muted-foreground">Account</span>
      {accounts.map((account) => (
        <button
          key={account.id}
          type="button"
          role="radio"
          aria-checked={account.id === value}
          onClick={() => onChange(account.id)}
          title={account.id === current ? `${account.name} (this thread's account)` : account.name}
          className={cn(
            "max-w-32 truncate rounded-full border px-2 py-0.5 text-xs transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
            account.id === value
              ? "border-foreground/30 bg-muted font-medium text-foreground"
              : "border-transparent text-muted-foreground",
          )}
        >
          {account.name}
        </button>
      ))}
    </div>
  )
}

function ModelRow({
  model,
  selected,
  favorite,
  shortcut,
  onSelect,
  onToggleFavorite,
}: {
  readonly model: PickerModel
  readonly selected: boolean
  readonly favorite: boolean
  readonly shortcut: string | undefined
  readonly onSelect: () => void
  readonly onToggleFavorite: () => void
}) {
  const provider = PROVIDERS[model.provider]
  return (
    <CommandItem
      value={modelKey(model)}
      keywords={[model.displayName, model.description, provider.vendor]}
      onSelect={onSelect}
      title={model.description}
      check={false}
      className="group/model pr-1.5"
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <ProviderIcon provider={model.provider} className="size-4 shrink-0" />
        <span className="shrink-0">{model.displayName}</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">{model.description}</span>
      </span>
      {selected && <Check className="text-foreground" aria-label="Selected" />}
      {shortcut !== undefined && (
        <Kbd className="hidden group-data-[selected=true]/model:inline-flex pointer-coarse:hidden">
          {shortcut}
        </Kbd>
      )}
      <RowToggle
        label={favorite ? `Unstar ${model.displayName}` : `Star ${model.displayName}`}
        pressed={favorite}
        onToggle={onToggleFavorite}
        className={cn(
          "text-muted-foreground",
          !favorite &&
            "opacity-0 group-hover/model:opacity-100 group-data-[selected=true]/model:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <Star className={cn("size-3.5", favorite && "fill-foreground text-foreground")} />
      </RowToggle>
    </CommandItem>
  )
}

function CliPickerNote({ provider }: { readonly provider: ProviderId }) {
  const result = useAtomValue(agentCliAtom(provider))
  const problem = AsyncResult.isSuccess(result) ? cliProblem(result.value) : undefined
  if (problem === undefined) return null
  return (
    <p className="flex gap-2 px-2.5 pb-1.5 text-xs text-warning">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span>
        {problem} Settings, under Providers, has the{" "}
        {AsyncResult.isSuccess(result) && result.value.path === null
          ? "install link"
          : "Update button"}
        .
      </span>
    </p>
  )
}
