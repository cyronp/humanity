import { useAtomValue } from "@effect/atom-react"
import { cn } from "cn"
import { DEFAULT_ACCOUNT, type ReasoningEffort } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronDown, ChevronRight, Columns3, Pin, Star, TriangleAlert } from "lucide-react"
import { type CSSProperties, type KeyboardEvent, type ReactNode, useRef, useState } from "react"
import {
  MENU_FOOTER,
  MENU_SURFACE,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  MenuDivider,
} from "@/components/ui/command"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { type Pill, Pills } from "@/components/Pills"
import { RowToggle } from "@/components/RowToggle"
import { Checkbox } from "@/components/ui/checkbox"
import { InputGroupButton } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { StopSlider } from "@/components/ui/slider"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ComposerMenuAnchor } from "@/features/chat/ComposerMenuAnchor"
import {
  COMPOSER_MENU_GAP,
  COMPOSER_MENU_PADDING,
  composerMenuSide,
} from "@/features/chat/composerMenu"
import { NARROW_HIDDEN } from "@/features/chat/ComposerShelf"
import { usePinnedDefaults } from "@/features/home/pinnedDefaults"
import { rankMatches } from "@/features/palette/rank"
import { isMac, shortcutLabel } from "@/lib/shortcuts"
import { readStoredJson, writeStoredJson } from "@/lib/storage"
import { useReturnFocus } from "@/lib/useReturnFocus"
import { ToolOffer } from "@/features/workflow/ToolOffer"
import { insideEditor, useShortcut } from "@/lib/useShortcut"
import { DEFAULT_EFFORT, effortFill, effortLabel, effortOptionsFor, effortStop } from "./effort.ts"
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
import { Expand } from "@/components/motion/Expand"

const SHORTCUT_PREFIX = isMac() ? "⌥" : "Alt+"

const FAVORITES_KEY = "humanity.favoriteModels"

const STARRED = "starred"

type Tab = ProviderId | typeof STARRED

const MAX_ROWS = 6

const ROW_REM = 2.25

const MAX_LIST_REM = (MAX_ROWS + 0.5) * ROW_REM

const ACCOUNTS_REM = 1.75

const NOTE_REM = 1.875

const CHROME_ESTIMATE_REM = 11

const providerLabel = (id: ProviderId) =>
  PROVIDERS[id].beta === true ? `${PROVIDERS[id].name} (Beta)` : PROVIDERS[id].name

const findModels = (models: ReadonlyArray<PickerModel>, search: string) =>
  rankMatches(
    models,
    ({ provider, displayName, description }) => ({
      title: displayName,
      keywords: [description, PROVIDERS[provider].name, PROVIDERS[provider].vendor],
    }),
    search,
  )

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
  readonly onEffortChange: (effort: ReasoningEffort | null) => void | Promise<void>
  readonly locked?: boolean
  readonly movesThread?: boolean
  readonly accountId?: string | undefined
  readonly disabled?: boolean
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly compare?: CompareChoices | undefined
  /** Offers to compare models where that is possible but turned off. */
  readonly offersCompare?: boolean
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
  offersCompare = false,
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

  const trigger = useRef<HTMLButtonElement>(null)
  const [side, setSide] = useState<"top" | "bottom">("top")
  const [openInside, setOpenInside] = useState(false)
  const open = openFromOutside ?? openInside
  const [chosenTab, setChosenTab] = useState<Tab>(provider)
  const [legacyOpen, setLegacyOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [highlighted, setHighlighted] = useState("")
  const [favorites, toggleFavorite] = useFavoriteModels()
  const [picking, setPicking] = useState(false)

  const others = compare?.others ?? []
  const comparing = compare !== undefined && (picking || others.length > 0)
  const searching = search.trim() !== ""
  const isFavorite = (model: PickerModel) => favorites.includes(modelKey(model))
  const starred = models.filter(isFavorite)
  const tabs: ReadonlyArray<Tab> = [
    ...(starred.length > 0 ? ([STARRED] as const) : []),
    ...providers,
  ]
  const tabbed = tabs.length > 1 || compare !== undefined
  const tab = tabs.includes(chosenTab) ? chosenTab : provider
  const listed = (id: Tab) =>
    id === STARRED ? starred : modelsOf(id).filter((model) => !model.legacy)
  const legacyOf = (id: Tab) => (id === STARRED ? [] : modelsOf(id).filter((model) => model.legacy))
  const legacy = legacyOf(tab)
  const found = searching ? findModels(models, search) : []
  const rows = [...listed(tab), ...(legacyOpen ? legacy : [])]
  const listHeight = (id: Tab) => {
    const count = listed(id).length + (legacyOf(id).length > 0 ? 1 : 0)
    const several = id !== STARRED && !locked && signedInAccounts(id).length > 1
    const noted = movesThread && id !== STARRED && (id !== provider || several)
    return Math.min(
      MAX_LIST_REM,
      (count > MAX_ROWS ? MAX_ROWS + 0.5 : count) * ROW_REM +
        (several ? ACCOUNTS_REM : 0) +
        (noted ? NOTE_REM : 0),
    )
  }
  const listRem = Math.max(...tabs.map(listHeight)) + 0.5
  const pickSide = () => {
    const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const needed =
      (listRem + CHROME_ESTIMATE_REM + (offersCompare && compare === undefined ? 2.5 : 0)) * remPx
    setSide(composerMenuSide(trigger.current, needed))
  }
  const setOpen = (next: boolean) => {
    if (next) pickSide()
    setOpenInside(next)
    tellOpen?.(next)
  }
  const { remember, onCloseAutoFocus } = useReturnFocus()
  useShortcut(
    "composer.model",
    disabled
      ? undefined
      : () => {
          if (!open) remember()
          setOpen(!open)
        },
    insideEditor,
  )

  const showTab = (next: Tab) => {
    const here =
      current !== undefined && (next === STARRED ? isFavorite(current) : next === provider)
        ? current
        : undefined
    const first = here ?? listed(next)[0]
    setChosenTab(next)
    setSearch("")
    setLegacyOpen(next !== STARRED && here?.legacy === true)
    setHighlighted(first === undefined ? "" : modelKey(first))
  }

  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setChosenAccounts({})
      setPicking(others.length > 0)
      showTab(current !== undefined && isFavorite(current) ? STARRED : provider)
    }
  }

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
    if (compare !== undefined && (add || comparing)) {
      setPicking(true)
      toggle(compare, model)
      return
    }
    onChange(choiceOf(model))
    setOpen(false)
  }

  const toggleComparing = () => {
    setPicking(!comparing)
    if (comparing && others.length > 0) compare.onOthersChange([])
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

  const onKeyDown = (event: KeyboardEvent) => {
    additive.current = event.shiftKey
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (step !== 0 && search === "" && event.target instanceof HTMLInputElement) {
      const next = tabs[tabs.indexOf(tab) + step]
      if (next === undefined) return
      event.preventDefault()
      showTab(next)
      return
    }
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
        checkbox={comparing}
        full={comparing && others.length + 1 >= compare.max}
        favorite={isFavorite(model)}
        shortcut={searching || index >= 9 ? undefined : `${SHORTCUT_PREFIX}${index + 1}`}
        onSelect={() => choose(model, additive.current)}
        onToggleFavorite={() => toggleFavorite(modelKey(model))}
      />
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip open={tipOpen && !open} onOpenChange={setTipOpen}>
        <PopoverTrigger asChild disabled={disabled} ref={trigger}>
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
              <ChevronDown className="shrink-0" />
            </InputGroupButton>
          </TooltipTrigger>
        </PopoverTrigger>
        {others.length === 0 ? (
          <TooltipContent side="top">
            {`${current === undefined ? selected : current.displayName} (${shortcutLabel("composer.model")})`}
          </TooltipContent>
        ) : (
          <TooltipContent side="top" align="end" className="flex flex-col items-start gap-1.5 py-2">
            <span className="text-muted-foreground">Runs on {runs.length} models</span>
            {runs.map((run, index) => (
              <span key={index} className="flex items-center gap-1.5">
                <ProviderIcon provider={run.provider} className="size-3.5" />
                {run.name}
              </span>
            ))}
          </TooltipContent>
        )}
      </Tooltip>
      <ComposerMenuAnchor />
      <PopoverContent
        side={side}
        align="end"
        sideOffset={COMPOSER_MENU_GAP}
        avoidCollisions={false}
        collisionPadding={COMPOSER_MENU_PADDING}
        onCloseAutoFocus={onCloseAutoFocus}
        aria-label="Choose a model"
        style={{ "--list": `${listRem}rem` } as CSSProperties}
        className={cn(
          "max-h-(--radix-popover-content-available-height) w-124 max-w-[min(calc(100vw-1rem),var(--radix-popover-content-available-width))] overflow-x-hidden overflow-y-auto",
          MENU_SURFACE,
        )}
      >
        <Command
          value={highlighted}
          onValueChange={setHighlighted}
          shouldFilter={false}
          onKeyDown={onKeyDown}
          onPointerDownCapture={(event) => {
            additive.current = event.shiftKey
          }}
          className={
            tabbed
              ? "min-h-[min(10rem,calc(var(--list)+5rem))]"
              : "min-h-[min(7.5rem,calc(var(--list)+2.5rem))]"
          }
        >
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder={providers.length > 1 ? "Search all models" : "Search models"}
          />
          <MenuDivider />
          {tabbed && (
            <>
              <div className="flex shrink-0 items-center gap-1 py-1.5">
                <Pills
                  label="Provider"
                  options={tabs.map(tabPill)}
                  value={searching ? undefined : tab}
                  onChange={showTab}
                  className="min-w-0 flex-1 flex-wrap"
                />
                {compare !== undefined && (
                  <CompareToggle pressed={comparing} max={compare.max} onToggle={toggleComparing} />
                )}
              </div>
              <MenuDivider />
            </>
          )}
          <div
            className={cn(
              "min-h-0",
              tabbed && "h-(--list) transition-[height] duration-200 ease-out",
            )}
          >
            <CommandList
              key={searching ? "search" : tab}
              well={false}
              rootClassName="h-full overflow-hidden animate-in duration-150 ease-out fade-in-0"
              className={cn("px-0", tabbed ? "h-full max-h-none" : "max-h-60")}
            >
              <CommandEmpty>No model matches.</CommandEmpty>
              {searching ? (
                [...new Set(found.map((model) => model.provider))].map((id) => (
                  <CommandGroup
                    key={id}
                    heading={providers.length > 1 ? providerLabel(id) : undefined}
                  >
                    {found.filter((model) => model.provider === id).map(row)}
                  </CommandGroup>
                ))
              ) : tab === STARRED ? (
                starred.map(row)
              ) : (
                <CommandGroup heading={tabbed ? undefined : providerLabel(tab)}>
                  {!locked && signedInAccounts(tab).length > 1 && (
                    <AccountChooser
                      accounts={signedInAccounts(tab)}
                      value={accountFor(tab)}
                      current={tab === provider ? accountId : undefined}
                      onChange={(id) => setChosenAccounts((chosen) => ({ ...chosen, [tab]: id }))}
                    />
                  )}
                  {movesThread && (tab !== provider || accountFor(tab) !== accountId) && (
                    <PickerNote>
                      Moves this thread to {tab === provider ? "this account" : PROVIDERS[tab].name}
                      . It gets this conversation as context.
                    </PickerNote>
                  )}
                  <CliPickerNote provider={tab} />
                  {answered[tab] && !connected[tab] && (
                    <PickerNote>
                      {PROVIDERS[tab].name} is not signed in. Settings, under Providers, shows how.
                    </PickerNote>
                  )}
                  {listed(tab).map(row)}
                  {legacy.length > 0 && (
                    <CommandItem
                      value={`legacy:${tab}`}
                      check={false}
                      aria-expanded={legacyOpen}
                      onSelect={() => setLegacyOpen((shown) => !shown)}
                      className="text-muted-foreground"
                    >
                      <ChevronRight
                        className={cn("transition-transform", legacyOpen && "rotate-90")}
                      />
                      <span className="flex-1">Legacy models</span>
                      <span className="text-xs">{legacy.length}</span>
                    </CommandItem>
                  )}
                  <Expand open={legacyOpen}>{legacy.map(row)}</Expand>
                </CommandGroup>
              )}
            </CommandList>
          </div>
        </Command>
        <Reasoning model={current} effort={effort} onPick={onEffortChange} />
        {offersCompare && compare === undefined && (
          <ToolOffer
            tool="arena"
            icon={<Columns3 />}
            action="Compare"
            onTurnedOn={() => setPicking(true)}
            className="shrink-0 border-t py-0.5 pr-1.5 pl-3"
          >
            Not sure which? Give this prompt to several.
          </ToolOffer>
        )}
      </PopoverContent>
    </Popover>
  )
}

const tabPill = (tab: Tab): Pill<Tab> =>
  tab === STARRED
    ? { value: tab, label: "Starred", icon: <Star className="size-3.5" /> }
    : {
        value: tab,
        label: PROVIDERS[tab].name,
        title: providerLabel(tab),
        icon: <ProviderIcon provider={tab} className="size-3.5" />,
      }

function CompareToggle({
  pressed,
  max,
  onToggle,
}: {
  readonly pressed: boolean
  readonly max: number
  readonly onToggle: () => void
}) {
  return (
    <IconButton
      variant="ghost"
      size="icon-sm"
      side="top"
      label="Compare models"
      tooltip={pressed ? "Back to one model" : `Compare up to ${max} models`}
      aria-pressed={pressed}
      className={cn(
        "shrink-0 rounded-full text-muted-foreground",
        pressed && "bg-foreground/10 text-foreground",
      )}
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.stopPropagation()
      }}
      onClick={onToggle}
    >
      <Columns3 />
    </IconButton>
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
  readonly onPick: (effort: ReasoningEffort | null) => void | Promise<void>
}) {
  const pins = usePinnedDefaults()
  const options = effortOptionsFor(model?.efforts)
  const selected = effort ?? DEFAULT_EFFORT
  const offered = options.some((option) => option.value === selected)
  const pinned = pins.pinned.effort === selected
  const [moved, setMoved] = useState<number>()
  const move = useRef(0)
  const stop = Math.min(moved ?? effortStop(options, effort), options.length - 1)
  const shown = moved === undefined ? selected : (options[stop]?.value ?? selected)
  const label = effortLabel(shown === DEFAULT_EFFORT ? null : shown)

  const pick = async (next: number) => {
    const option = options[next]
    if (option === undefined) return
    move.current += 1
    const mine = move.current
    setMoved(next)
    await onPick(option.value === DEFAULT_EFFORT ? null : option.value)
    if (move.current === mine) setMoved(undefined)
  }

  if (model?.efforts?.length === 0) {
    return (
      <div className={cn(MENU_FOOTER, "shrink-0")}>
        <p className="flex h-8 items-center justify-between px-2.5 text-2sm text-muted-foreground">
          <span>Reasoning</span>
          <span>Not offered</span>
        </p>
      </div>
    )
  }
  return (
    <div className={cn(MENU_FOOTER, "flex shrink-0 flex-col gap-1 pt-1.5 pb-1")}>
      <div className="flex h-6 items-center gap-2 pr-1.5 pl-2.5 text-2sm">
        <span className="text-muted-foreground">Reasoning</span>
        <span className="font-medium">{label}</span>
        {shown === DEFAULT_EFFORT && (
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            The model picks its own level
          </span>
        )}
        <RowToggle
          name={effortLabel(effort)}
          label={pinned ? "Unpin" : "Pin as default"}
          pressed={pinned}
          disabled={!pins.ready}
          onToggle={() => void pins.toggle("effort", selected)}
          className="ml-auto"
        >
          <Pin className={cn("size-3.5", pinned && "fill-current")} />
        </RowToggle>
      </div>
      <StopSlider
        aria-label="Reasoning effort"
        className="mx-2.5 w-auto"
        value={stop}
        stops={options.length}
        valueText={label}
        fillClassName={effortFill(shown)}
        onPointerDown={() => {
          move.current += 1
        }}
        onValueChange={setMoved}
        onValueCommit={(next) => void pick(next)}
        onClick={() => {
          if (!offered && moved === undefined) void pick(stop)
        }}
      />
      {!offered && moved === undefined && (
        <p className="px-2.5 pt-0.5 text-xs text-muted-foreground">
          {effortLabel(effort)} is not one of this model&apos;s levels.
        </p>
      )}
      {pins.error !== undefined && (
        <InlineError className="px-2.5 pt-0.5 text-xs">
          The default was not changed: {pins.error}
        </InlineError>
      )}
    </div>
  )
}

function PickerNote({ children }: { readonly children: ReactNode }) {
  return <p className="px-2.5 pt-2 pb-1.5 text-xs text-muted-foreground">{children}</p>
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
      className="flex flex-wrap items-center gap-1 pt-1.5 pr-1.5 pl-2.5"
      onKeyDown={(event) => {
        if (event.key === "Enter") event.stopPropagation()
      }}
    >
      <span className="pr-1 text-xs text-muted-foreground">Account</span>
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
  checkbox,
  full,
  favorite,
  shortcut,
  onSelect,
  onToggleFavorite,
}: {
  readonly model: PickerModel
  readonly selected: boolean
  readonly checkbox: boolean
  readonly full: boolean
  readonly favorite: boolean
  readonly shortcut: string | undefined
  readonly onSelect: () => void
  readonly onToggleFavorite: () => void
}) {
  return (
    <CommandItem
      value={modelKey(model)}
      onSelect={onSelect}
      title={model.description}
      check={false}
      className="group/model pr-1.5"
    >
      <span
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5",
          full && !selected && "opacity-50",
        )}
      >
        {checkbox && (
          <Checkbox checked={selected} tabIndex={-1} aria-hidden className="pointer-events-none" />
        )}
        <ProviderIcon provider={model.provider} className="size-4 shrink-0" />
        <span className="shrink-0">{model.displayName}</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">{model.description}</span>
      </span>
      {selected &&
        (checkbox ? (
          <span className="sr-only">Selected</span>
        ) : (
          <Check className="text-foreground" aria-label="Selected" />
        ))}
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
    <p className="flex gap-2 px-2.5 pt-2 pb-1.5 text-xs text-warning">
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
