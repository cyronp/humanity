import { Result, Schema } from "effect"
import { type KeepSuggestion, suggestionIn } from "./Keep.ts"
import { planIn, type ProposedPlan } from "./Plan.ts"
import {
  HUMANITY_MCP_SERVER,
  isVisualToolName,
  parseMcpToolName,
  type VisualToolName,
} from "./Policy.ts"
import type { AssistantBlock } from "./Session.ts"

export const PAGE_SCROLLBAR = "<style>:where(html){scrollbar-width:none}</style>"

export const VISUAL_LIMITS = {
  title: 120,
  label: 80,
  cell: 160,
  detail: 300,
  unit: 16,
  points: 200,
  bars: 40,
  series: 5,
  numbers: 6,
  options: 4,
  rows: 12,
  steps: 20,
  html: 200_000,
  height: { min: 80, max: 900, usual: 360 },
} as const

const text = (max: number) =>
  Schema.String.check(
    Schema.makeFilter((value: string) => value.trim() !== "" || "must not be blank"),
    Schema.isMaxLength(max),
  )

const maybe = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))

const list = <S extends Schema.Top>(schema: S, min: number, max: number) =>
  Schema.Array(schema).check(Schema.isMinLength(min), Schema.isMaxLength(max))

export const ChartType = Schema.Literals(["line", "bar", "area"])
export type ChartType = typeof ChartType.Type

const ChartFields = Schema.Struct({
  title: text(VISUAL_LIMITS.title),
  type: ChartType,
  labels: list(text(VISUAL_LIMITS.label), 2, VISUAL_LIMITS.points),
  series: list(
    Schema.Struct({
      name: text(VISUAL_LIMITS.label),
      values: Schema.Array(Schema.NullOr(Schema.Finite)),
    }),
    1,
    VISUAL_LIMITS.series,
  ),
  unit: maybe(text(VISUAL_LIMITS.unit)),
  source: text(VISUAL_LIMITS.detail),
})

export const ChartVisual = ChartFields.check(
  Schema.makeFilter((chart: typeof ChartFields.Type) => {
    const uneven = chart.series.find((series) => series.values.length !== chart.labels.length)
    if (uneven !== undefined) {
      return `"${uneven.name}" has ${uneven.values.length} values for ${chart.labels.length} labels; give one value per label, null where there is none`
    }
    if (new Set(chart.series.map((series) => series.name)).size !== chart.series.length) {
      return "each series needs a name of its own"
    }
    if (chart.type === "bar" && chart.labels.length * chart.series.length > VISUAL_LIMITS.bars) {
      return `a bar chart takes at most ${VISUAL_LIMITS.bars} bars in all; use a line, or group the smallest`
    }
    return true
  }),
)
export type ChartVisual = typeof ChartVisual.Type

export const NumbersVisual = Schema.Struct({
  title: text(VISUAL_LIMITS.title),
  numbers: list(
    Schema.Struct({
      label: text(VISUAL_LIMITS.label),
      value: Schema.Finite,
      unit: maybe(text(VISUAL_LIMITS.unit)),
      before: maybe(Schema.Finite),
      better: maybe(Schema.Literals(["lower", "higher"])),
    }),
    1,
    VISUAL_LIMITS.numbers,
  ),
  source: text(VISUAL_LIMITS.detail),
})
export type NumbersVisual = typeof NumbersVisual.Type
export type KeyNumber = NumbersVisual["numbers"][number]

const ComparisonFields = Schema.Struct({
  title: text(VISUAL_LIMITS.title),
  options: list(text(VISUAL_LIMITS.label), 2, VISUAL_LIMITS.options),
  rows: list(
    Schema.Struct({
      label: text(VISUAL_LIMITS.label),
      values: Schema.Array(text(VISUAL_LIMITS.cell)),
    }),
    1,
    VISUAL_LIMITS.rows,
  ),
  recommended: maybe(text(VISUAL_LIMITS.label)),
  reason: maybe(text(VISUAL_LIMITS.detail)),
  source: maybe(text(VISUAL_LIMITS.detail)),
})

export const ComparisonVisual = ComparisonFields.check(
  Schema.makeFilter((comparison: typeof ComparisonFields.Type) => {
    const uneven = comparison.rows.find((row) => row.values.length !== comparison.options.length)
    if (uneven !== undefined) {
      return `the row "${uneven.label}" has ${uneven.values.length} values for ${comparison.options.length} options; give one value per option`
    }
    if (new Set(comparison.options).size !== comparison.options.length) {
      return "each option needs a name of its own"
    }
    const { recommended } = comparison
    if (recommended != null && !comparison.options.includes(recommended)) {
      return `\`recommended\` must be one of the options, as written: ${comparison.options.join(", ")}`
    }
    return true
  }),
)
export type ComparisonVisual = typeof ComparisonVisual.Type

export const TimelineStatus = Schema.Literals(["done", "current", "next", "blocked"])
export type TimelineStatus = typeof TimelineStatus.Type

export const TimelineVisual = Schema.Struct({
  title: text(VISUAL_LIMITS.title),
  steps: list(
    Schema.Struct({
      title: text(VISUAL_LIMITS.title),
      status: TimelineStatus,
      detail: maybe(text(VISUAL_LIMITS.detail)),
      when: maybe(text(VISUAL_LIMITS.label)),
    }),
    1,
    VISUAL_LIMITS.steps,
  ),
  source: maybe(text(VISUAL_LIMITS.detail)),
})
export type TimelineVisual = typeof TimelineVisual.Type

export const PageVisual = Schema.Struct({
  title: text(VISUAL_LIMITS.title),
  html: text(VISUAL_LIMITS.html),
  height: maybe(
    Schema.Int.check(
      Schema.isBetween({ minimum: VISUAL_LIMITS.height.min, maximum: VISUAL_LIMITS.height.max }),
    ),
  ),
  source: maybe(text(VISUAL_LIMITS.detail)),
})
export type PageVisual = typeof PageVisual.Type

export type Visual =
  | { readonly tool: "show_chart"; readonly data: ChartVisual }
  | { readonly tool: "show_numbers"; readonly data: NumbersVisual }
  | { readonly tool: "show_comparison"; readonly data: ComparisonVisual }
  | { readonly tool: "show_timeline"; readonly data: TimelineVisual }
  | { readonly tool: "show_page"; readonly data: PageVisual }

export const VISUAL_NAMES: Readonly<Record<VisualToolName, string>> = {
  show_chart: "a chart",
  show_numbers: "key numbers",
  show_comparison: "a comparison",
  show_timeline: "a timeline",
  show_page: "a page",
}

const EVERY_PROBLEM = { errors: "all" } as const

const chartResult = Schema.decodeUnknownResult(ChartVisual, EVERY_PROBLEM)
const numbersResult = Schema.decodeUnknownResult(NumbersVisual, EVERY_PROBLEM)
const comparisonResult = Schema.decodeUnknownResult(ComparisonVisual, EVERY_PROBLEM)
const timelineResult = Schema.decodeUnknownResult(TimelineVisual, EVERY_PROBLEM)
const pageResult = Schema.decodeUnknownResult(PageVisual, EVERY_PROBLEM)

export const readVisual = (tool: VisualToolName, input: unknown): Result.Result<Visual, string> => {
  const read = () => {
    switch (tool) {
      case "show_chart":
        return Result.map(chartResult(input), (data): Visual => ({ tool, data }))
      case "show_numbers":
        return Result.map(numbersResult(input), (data): Visual => ({ tool, data }))
      case "show_comparison":
        return Result.map(comparisonResult(input), (data): Visual => ({ tool, data }))
      case "show_timeline":
        return Result.map(timelineResult(input), (data): Visual => ({ tool, data }))
      case "show_page":
        return Result.map(pageResult(input), (data): Visual => ({ tool, data }))
    }
  }
  return Result.mapError(read(), (error) => error.message)
}

export const visualIn = (toolName: string, input: unknown): Visual | undefined => {
  const parsed = parseMcpToolName(toolName)
  if (parsed?.server !== HUMANITY_MCP_SERVER || !isVisualToolName(parsed.tool)) return undefined
  return Result.getOrUndefined(readVisual(parsed.tool, input))
}

const PLAIN = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 })
const SMALL = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 })
const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })

export const formatNumber = (value: number, compact = false): string =>
  (compact ? COMPACT : Math.abs(value) < 1 ? SMALL : PLAIN).format(value).replace(/^-/, "−")

const BEFORE_VALUE = /^[$€£¥₩₹]$/
const AGAINST_VALUE = /^(?:%|×|x|°[CF]?)$/

export const withUnit = (number: string, unit: string | null | undefined): string => {
  if (unit == null) return number
  if (BEFORE_VALUE.test(unit)) {
    return number.startsWith("−") ? `−${unit}${number.slice(1)}` : `${unit}${number}`
  }
  return AGAINST_VALUE.test(unit) ? `${number}${unit}` : `${number} ${unit}`
}

export const formatValue = (
  value: number,
  unit: string | null | undefined,
  compact = false,
): string => withUnit(formatNumber(value, compact), unit)

export interface NumberChange {
  readonly text: string
  readonly direction: "up" | "down" | "same"
  readonly verdict: "better" | "worse" | "neutral"
}

const signed = (value: number, digits: number) =>
  `${value > 0 ? "+" : "−"}${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: digits })}`

export const changeOf = ({ value, before, unit, better }: KeyNumber): NumberChange | undefined => {
  if (before == null) return undefined
  const difference = value - before
  if (difference === 0) return { text: "No change", direction: "same", verdict: "neutral" }
  const direction = difference > 0 ? "up" : "down"
  const verdict =
    better == null ? "neutral" : (better === "higher") === (direction === "up") ? "better" : "worse"
  const share = (difference / Math.abs(before)) * 100
  const change =
    unit === "%"
      ? `${signed(difference, 1)} pts`
      : before === 0
        ? withUnit(signed(difference, 2), unit)
        : `${signed(share, Math.abs(share) < 10 ? 1 : 0)}%`
  return { text: change, direction, verdict }
}

const inCell = (value: string) => value.replace(/\s+/g, " ").replaceAll("|", "\\|").trim()

const markdownTable = (
  head: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
): string =>
  [head, head.map(() => "---"), ...rows]
    .map((row) => `| ${row.map(inCell).join(" | ")} |`)
    .join("\n")

const STATUS_TEXT: Readonly<Record<TimelineStatus, string>> = {
  done: "[x]",
  current: "[ ] (in progress)",
  next: "[ ]",
  blocked: "[ ] (blocked)",
}

const visualBody = (visual: Visual): string => {
  switch (visual.tool) {
    case "show_chart": {
      const { labels, series, unit } = visual.data
      return markdownTable(
        ["", ...series.map((each) => each.name)],
        labels.map((label, index) => [
          label,
          ...series.map((each) => {
            const value = each.values[index]
            return value == null ? "–" : formatValue(value, unit)
          }),
        ]),
      )
    }
    case "show_numbers":
      return visual.data.numbers
        .map((number) => {
          const change = changeOf(number)
          const before =
            number.before == null || change === undefined
              ? ""
              : ` (${change.text}, from ${formatValue(number.before, number.unit)})`
          return `- ${number.label}: ${formatValue(number.value, number.unit)}${before}`
        })
        .join("\n")
    case "show_comparison": {
      const { options, rows, recommended, reason } = visual.data
      const table = markdownTable(
        ["", ...options],
        rows.map((row) => [row.label, ...row.values]),
      )
      const pick = [recommended == null ? null : `Recommended: ${recommended}.`, reason ?? null]
        .filter((part) => part !== null)
        .join(" ")
      return pick === "" ? table : `${table}\n\n${pick}`
    }
    case "show_timeline":
      return visual.data.steps
        .map((step) =>
          [
            `- ${STATUS_TEXT[step.status]} ${step.title}`,
            step.when == null ? "" : ` (${step.when})`,
            step.detail == null ? "" : `: ${step.detail}`,
          ].join(""),
        )
        .join("\n")
    case "show_page":
      return `\`\`\`html\n${visual.data.html}\n\`\`\``
  }
}

export const visualText = (visual: Visual): string => {
  const { title, source } = visual.data
  return [`**${title}**`, visualBody(visual), source == null ? null : `Source: ${source}`]
    .filter((part) => part !== null)
    .join("\n\n")
}

export type ReplyPart =
  | { readonly _tag: "text"; readonly text: string }
  | { readonly _tag: "visual"; readonly toolUseId: string; readonly visual: Visual }
  | { readonly _tag: "plan"; readonly toolUseId: string; readonly plan: ProposedPlan }
  | {
      readonly _tag: "suggestion"
      readonly toolUseId: string
      readonly suggestion: KeepSuggestion
    }

const shownPart = (block: AssistantBlock): ReplyPart | undefined => {
  if (block._tag !== "tool_use") return undefined
  const { toolUseId, toolName, input } = block
  const visual = visualIn(toolName, input)
  if (visual !== undefined) return { _tag: "visual", toolUseId, visual }
  const plan = planIn(toolName, input)
  if (plan !== undefined) return { _tag: "plan", toolUseId, plan }
  const suggestion = suggestionIn(toolName, input)
  return suggestion === undefined ? undefined : { _tag: "suggestion", toolUseId, suggestion }
}

export const splitReply = (
  blocks: ReadonlyArray<AssistantBlock>,
): { readonly work: ReadonlyArray<AssistantBlock>; readonly reply: ReadonlyArray<ReplyPart> } => {
  const shown = new Map<AssistantBlock, ReplyPart>()
  for (const block of blocks) {
    const part = shownPart(block)
    if (part !== undefined) shown.set(block, part)
  }
  const lastCall = blocks.findLastIndex((block) => block._tag === "tool_use" && !shown.has(block))
  const work: Array<AssistantBlock> = []
  const reply: Array<ReplyPart> = []
  blocks.forEach((block, index) => {
    const part = shown.get(block)
    if (part !== undefined) {
      reply.push(part)
    } else if (block._tag === "text" && index > lastCall) {
      if (block.text.trim() !== "") reply.push({ _tag: "text", text: block.text })
    } else {
      work.push(block)
    }
  })
  return { work, reply }
}

export const replyText = (reply: ReadonlyArray<ReplyPart>): string =>
  reply
    .flatMap((part) =>
      part._tag === "text"
        ? [part.text.trim()]
        : part._tag === "visual"
          ? [visualText(part.visual)]
          : [],
    )
    .join("\n\n")
