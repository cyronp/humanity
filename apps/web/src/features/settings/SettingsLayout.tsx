import { cn } from "cn"
import { Plus, XIcon } from "lucide-react"
import { type ComponentType, createContext, type ReactNode, useContext } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { DialogClose } from "@/components/ui/dialog"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ResultsContext, SETTINGS_HEADING, useResults } from "./SettingsResults.tsx"

const DescriptionContext = createContext<ReactNode>(undefined)
const GroupContext = createContext<"all" | "found" | undefined>(undefined)

const FOUND = "not-has-[[data-setting-row]]:hidden"
const ONLY_FOUND =
  "[&>*:not([data-setting-row],[data-setting-title],[role=alert],:has([data-setting-row],[role=alert]))]:hidden"

const HIGHLIGHT = cn(
  "relative isolate scroll-my-6 before:pointer-events-none before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:bg-muted before:opacity-0 before:transition-opacity before:duration-500 before:smooth-11",
  "data-highlight:before:opacity-100",
)

export function SettingsHeader({
  id,
  title,
  children,
}: {
  readonly id: string
  readonly title: string
  readonly children?: ReactNode
}) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-3 pr-2 pl-4 md:pr-6 md:pl-8">
      <h2 id={id} className="shrink-0 text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
      <Hint label="Close">
        <DialogClose asChild>
          <Button variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground">
            <XIcon />
            <span className="sr-only">Close</span>
          </Button>
        </DialogClose>
      </Hint>
    </div>
  )
}

export function SettingsFrame({
  id,
  title,
  resultsTitle = title,
  description,
  item,
  children,
}: {
  readonly id: string
  readonly title: string
  readonly resultsTitle?: string | undefined
  readonly description?: ReactNode
  readonly item?: ReactNode
  readonly children: ReactNode
}) {
  const results = useResults()
  if (results !== undefined) {
    return (
      <ResultsContext.Provider value={{ ...results, page: resultsTitle }}>
        {children}
      </ResultsContext.Provider>
    )
  }
  return (
    <section aria-labelledby={id} className="flex min-h-0 flex-1 flex-col">
      <SettingsHeader id={id} title={title}>
        {item}
      </SettingsHeader>
      <DescriptionContext.Provider value={description}>{children}</DescriptionContext.Provider>
    </section>
  )
}

export function SettingsScroll({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <ScrollArea
      className="min-h-0 min-w-0 flex-1"
      viewportClassName="scroll-fade-y [--scroll-fade-size:1.5rem]"
    >
      <div
        className={cn(
          "@container/settings-pane flex w-full min-w-0 flex-col px-4 pt-2 pb-12 md:px-8",
          className,
        )}
      >
        {children}
      </div>
    </ScrollArea>
  )
}

export function SettingsPane({ children }: { readonly children: ReactNode }) {
  const description = useContext(DescriptionContext)
  if (useResults() !== undefined) return children
  return (
    <SettingsScroll>
      {description !== undefined && (
        <p className="pb-4 text-2sm text-muted-foreground">{description}</p>
      )}
      <div className="flex min-w-0 flex-col">{children}</div>
    </SettingsScroll>
  )
}

export function SettingsGroup({
  title,
  children,
}: {
  readonly title?: string
  readonly children: ReactNode
}) {
  const results = useResults()
  if (results === undefined) {
    return (
      <section className={cn("flex flex-col gap-1 not-first:mt-9", HIGHLIGHT)} data-setting={title}>
        {title !== undefined && <h3 className={SETTINGS_HEADING}>{title}</h3>}
        {children}
      </section>
    )
  }
  const whole = title !== undefined && results.labels.has(title)
  return (
    <GroupContext.Provider value={whole ? "all" : "found"}>
      <section
        data-setting-row={whole ? "" : undefined}
        className={cn("flex flex-col gap-1 pb-9", !whole && [FOUND, ONLY_FOUND])}
      >
        <h3 data-setting-title="" className={SETTINGS_HEADING}>
          {results.page}
          {title !== undefined && (
            <span className="font-normal text-muted-foreground"> · {title}</span>
          )}
        </h3>
        {children}
      </section>
    </GroupContext.Provider>
  )
}

export interface SettingsListItem {
  readonly id: string
  readonly label: string
  readonly icon: ReactNode
  readonly status?: ReactNode
}

export function SettingsSplit({
  label,
  items,
  selected,
  onSelect,
  add,
  children,
}: {
  readonly label: string
  readonly items: ReadonlyArray<SettingsListItem>
  readonly selected: string
  readonly onSelect: (id: string) => void
  readonly add?: { readonly label: string; readonly onClick: () => void }
  readonly children: ReactNode
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav aria-label={label} className="w-full shrink-0 px-4 pt-1 pb-4 md:px-8">
        <ul className="flex flex-wrap gap-1">
          {items.map((item) => {
            const active = item.id === selected
            return (
              <li key={item.id}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "h-8 gap-2 rounded-full px-3 font-normal text-muted-foreground [&_svg]:size-4",
                    active &&
                      "bg-selected font-medium text-foreground hover:bg-selected dark:hover:bg-selected",
                  )}
                >
                  {item.icon}
                  {item.label}
                  {item.status}
                </Button>
              </li>
            )
          })}
          {add !== undefined && (
            <li>
              <Button
                variant="ghost"
                size="sm"
                onClick={add.onClick}
                className="h-8 rounded-full px-3 font-normal text-muted-foreground"
              >
                <Plus />
                {add.label}
              </Button>
            </li>
          )}
        </ul>
      </nav>
      <SettingsPane>{children}</SettingsPane>
    </div>
  )
}

export function SettingsRow({
  label,
  labelId,
  detail,
  stacked = false,
  children,
}: {
  readonly label: string
  readonly labelId?: string
  readonly detail?: ReactNode
  readonly stacked?: boolean
  readonly children: ReactNode
}) {
  const results = useResults()
  const group = useContext(GroupContext)
  if (results !== undefined && group !== "all" && !results.labels.has(label)) return null
  return (
    <div
      data-setting={label}
      data-setting-row=""
      className={cn(
        "flex gap-x-6 gap-y-2",
        stacked ? "flex-col py-3.5" : "min-h-13 flex-wrap items-center justify-between py-2.5",
        HIGHLIGHT,
      )}
    >
      <div className={cn("flex min-w-0 flex-col", !stacked && "flex-1 basis-64")}>
        <span id={labelId} className="text-sm">
          {label}
        </span>
        {detail !== undefined && <span className="text-2sm text-muted-foreground">{detail}</span>}
      </div>
      {children}
    </div>
  )
}

/** Settings side by side, each in a card. */
export function SettingsCards({ children }: { readonly children: ReactNode }) {
  return (
    <div className="@container pt-2">
      <div className="grid gap-3 @md:grid-cols-2 @4xl:grid-cols-3">{children}</div>
    </div>
  )
}

/** One setting as a card: a picture on top, its words under it. */
export function SettingsCard({
  label,
  className,
  children,
}: {
  readonly label: string
  readonly className?: string
  readonly children: ReactNode
}) {
  const results = useResults()
  const group = useContext(GroupContext)
  if (results !== undefined && group !== "all" && !results.labels.has(label)) return null
  return (
    <label
      data-setting={label}
      data-setting-row=""
      className={cn("scroll-my-6 data-highlight:ring-2 data-highlight:ring-primary/40", className)}
    >
      {children}
    </label>
  )
}

export function SettingsRows({ children }: { readonly children: ReactNode }) {
  const results = useResults()
  const group = useContext(GroupContext)
  if (results !== undefined && group === undefined) {
    return (
      <SettingsGroup>
        <SettingsRows>{children}</SettingsRows>
      </SettingsGroup>
    )
  }
  return (
    <div className={cn("flex flex-col divide-y divide-border/60", group === "found" && ONLY_FOUND)}>
      {children}
    </div>
  )
}

export function SettingsChoice<Value extends string>({
  labelledBy,
  options,
  value,
  onChange,
  disabled = false,
}: {
  readonly labelledBy: string
  readonly options: ReadonlyArray<{
    readonly value: Value
    readonly label: string
    readonly icon?: ComponentType<{ readonly className?: string; readonly "aria-hidden"?: "true" }>
  }>
  readonly value: Value
  readonly onChange: (value: Value) => void
  readonly disabled?: boolean
}) {
  return (
    <ToggleGroup
      type="single"
      aria-labelledby={labelledBy}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next)
        if (option !== undefined) onChange(option.value)
      }}
    >
      {options.map(({ value: option, label, icon: Icon }) => (
        <ToggleGroupItem key={option} value={option}>
          {Icon !== undefined && <Icon className="size-4" aria-hidden="true" />}
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
