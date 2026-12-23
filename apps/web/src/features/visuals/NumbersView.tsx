import {
  changeOf,
  formatNumber,
  formatValue,
  type KeyNumber,
  type NumberChange,
  type NumbersVisual,
  withUnit,
} from "@humanity/contracts"
import { cn } from "cn"
import { ArrowDown, ArrowUp, Equal } from "lucide-react"

const COMPACT_FROM = 1_000_000

const VERDICT_CLASS: Readonly<Record<NumberChange["verdict"], string>> = {
  better: "text-success",
  worse: "text-destructive",
  neutral: "text-foreground",
}

const DIRECTION_ICON = { up: ArrowUp, down: ArrowDown, same: Equal } as const

const VERDICT_TEXT: Readonly<Record<NumberChange["verdict"], string>> = {
  better: ", better",
  worse: ", worse",
  neutral: "",
}

const COLUMNS: Readonly<Record<number, string>> = {
  1: "",
  2: "@2xs:grid-cols-2",
  3: "@sm:grid-cols-3",
  4: "@2xs:grid-cols-2 @lg:grid-cols-4",
}

export function NumbersView({ visual: { numbers } }: { readonly visual: NumbersVisual }) {
  return (
    <div className="@container">
      <dl
        className={cn(
          "grid grid-cols-1 gap-x-6 gap-y-5",
          COLUMNS[numbers.length] ?? "@2xs:grid-cols-2 @sm:grid-cols-3",
        )}
      >
        {numbers.map((number, index) => (
          <Tile key={index} number={number} />
        ))}
      </dl>
    </div>
  )
}

function Tile({ number }: { readonly number: KeyNumber }) {
  const { label, value, unit, before } = number
  const change = changeOf(number)
  const compact = Math.abs(value) >= COMPACT_FROM
  const spaced = unit != null && withUnit("0", unit) === `0 ${unit}`
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-2sm text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-col gap-2">
        <span className="text-2xl leading-tight font-semibold tracking-tight">
          {spaced ? formatNumber(value, compact) : formatValue(value, unit, compact)}
          {spaced && <span className="text-sm font-normal text-muted-foreground"> {unit}</span>}
        </span>
        {before != null && change !== undefined && (
          <>
            <BeforeAfter before={before} value={value} />
            <span className="flex flex-wrap items-center gap-x-1.5 text-xs">
              <Change change={change} />
              <span className="text-muted-foreground">
                from {formatValue(before, unit, Math.abs(before) >= COMPACT_FROM)}
              </span>
            </span>
          </>
        )}
      </dd>
    </div>
  )
}

function Change({ change }: { readonly change: NumberChange }) {
  const Icon = DIRECTION_ICON[change.direction]
  return (
    <span className={cn("flex items-center gap-0.5 font-medium", VERDICT_CLASS[change.verdict])}>
      <Icon aria-hidden="true" className="size-3" />
      {change.text}
      <span className="sr-only">{VERDICT_TEXT[change.verdict]}</span>
    </span>
  )
}

function BeforeAfter({ before, value }: { readonly before: number; readonly value: number }) {
  const max = Math.max(before, value)
  if (before < 0 || value < 0 || max === 0) return null
  const width = (amount: number) => ({ width: `${(amount / max) * 100}%` })
  return (
    <span aria-hidden="true" className="flex flex-col gap-0.5">
      <span className="h-1 min-w-0.5 rounded-r-xs bg-muted-foreground/35" style={width(before)} />
      <span className="h-1 min-w-0.5 rounded-r-xs bg-chart-1" style={width(value)} />
    </span>
  )
}
