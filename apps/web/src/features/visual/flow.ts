import {
  type ClickedElement,
  clickStepOf,
  describeStep,
  type FlowOutcome,
  maskUrl,
  type MeasuredBox,
  overlapsIn,
  redactText,
  routeOf,
  type VisualStep,
} from "@humanity/contracts"
import type { Adjustment, FoundElement, RecordedClick } from "./scripts.ts"

export const VIEWPORTS = [
  { id: "phone", label: "Phone", width: 390, height: 844 },
  { id: "tablet", label: "Tablet", width: 820, height: 1180 },
  { id: "desktop", label: "Desktop", width: 1440, height: 900 },
] as const

export interface PageDriver {
  /** Resolves once the page has loaded, or to why it did not. */
  readonly open: (path: string) => Promise<string | undefined>
  readonly find: (selector: string) => Promise<FoundElement>
  readonly click: (selector: string) => Promise<boolean>
  readonly measure: (selectors: ReadonlyArray<string>) => Promise<ReadonlyArray<MeasuredBox>>
  readonly settle: () => Promise<void>
}

export interface FlowRun {
  readonly outcome: FlowOutcome
  readonly step: number | null
  readonly detail: string
}

const PASSED: FlowRun = { outcome: "passed", step: null, detail: "Every step passed." }

const words = (text: string) => text.replace(/\s+/g, " ").trim()

/**
 * Plays the steps on one page. It stops, rather than guess, when a target is not one single
 * element, and before a click that may change something unless the human allows it.
 */
export const runFlow = async (
  steps: ReadonlyArray<VisualStep>,
  page: PageDriver,
  options: {
    readonly allow: (step: VisualStep) => Promise<boolean>
    readonly cancelled: () => boolean
    readonly onStep?: (index: number) => void
  },
): Promise<FlowRun> => {
  for (const [index, step] of steps.entries()) {
    if (options.cancelled()) return { outcome: "stopped", step: index, detail: "You stopped it." }
    options.onStep?.(index)
    const problem = await playStep(step, page, options.allow).catch(
      (cause: unknown): StepProblem => ({
        outcome: "stopped",
        detail: cause instanceof Error ? cause.message : "The page did not answer.",
      }),
    )
    if (problem !== undefined) return { ...problem, step: index }
  }
  return PASSED
}

type StepProblem = Pick<FlowRun, "outcome" | "detail">

const missing = (selector: string, count: number): StepProblem =>
  count === 0
    ? { outcome: "failed", detail: `Nothing on the page matches ${selector}.` }
    : {
        outcome: "stopped",
        detail: `${count} elements match ${selector}, so it is not clear which one is meant.`,
      }

const playStep = async (
  step: VisualStep,
  page: PageDriver,
  allow: (step: VisualStep) => Promise<boolean>,
): Promise<StepProblem | undefined> => {
  switch (step._tag) {
    case "Navigate": {
      const trouble = await page.open(step.path)
      return trouble === undefined ? undefined : { outcome: "stopped", detail: trouble }
    }
    case "Click": {
      const found = await page.find(step.selector)
      if (found.count !== 1) return missing(step.selector, found.count)
      if (!found.visible) {
        return { outcome: "failed", detail: `${step.label || step.selector} is not visible.` }
      }
      if (found.covered) {
        return {
          outcome: "failed",
          detail: `Something covers ${step.label || step.selector}, so it can't be clicked.`,
        }
      }
      if (step.sideEffect && !(await allow(step))) {
        return { outcome: "stopped", detail: `You did not allow "${describeStep(step)}".` }
      }
      if (!(await page.click(step.selector))) return missing(step.selector, 0)
      await page.settle()
      return undefined
    }
    case "Visible": {
      const found = await page.find(step.selector)
      if (found.count !== 1) return missing(step.selector, found.count)
      return found.visible
        ? undefined
        : { outcome: "failed", detail: `${step.label || step.selector} is not visible.` }
    }
    case "Text": {
      const found = await page.find(step.selector)
      if (found.count !== 1) return missing(step.selector, found.count)
      return words(found.text).includes(words(step.text))
        ? undefined
        : {
            outcome: "failed",
            detail: `Expected "${step.text}" and found "${words(found.text).slice(0, 200)}".`,
          }
    }
    case "NoOverlap": {
      const boxes = await page.measure(step.selectors)
      const gone = step.selectors.filter(
        (selector) => !boxes.some((box) => box.selector === selector),
      )
      if (gone[0] !== undefined) return missing(gone[0], 0)
      const [overlap] = overlapsIn(boxes)
      return overlap === undefined
        ? undefined
        : {
            outcome: "failed",
            detail: `${overlap.a} and ${overlap.b} overlap by ${overlap.area} square pixels.`,
          }
    }
  }
}

/** The first address of a page only tells where the clicks began, so it is a step of its own. */
export const startRecording = (url: string): ReadonlyArray<VisualStep> => [
  { _tag: "Navigate", path: routeOf(url) },
]

export interface Recorded {
  readonly steps: ReadonlyArray<VisualStep>
  /** Clicks on fields that may hold a secret. */
  readonly left: number
}

export const recordClicks = (
  recorded: Recorded,
  clicks: ReadonlyArray<RecordedClick>,
): Recorded => {
  const steps = clicks.map((click: ClickedElement & { readonly name: string }) =>
    clickStepOf(click),
  )
  const kept = steps.filter((step) => step !== undefined)
  return {
    steps: [...recorded.steps, ...kept],
    left: recorded.left + steps.length - kept.length,
  }
}

const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`)

/** What goes in the message, for the human to edit. */
export const adjustmentMessage = (adjustment: Adjustment): string => {
  const moved = adjustment.elements.filter((each) => each.dx !== 0 || each.dy !== 0)
  const still = adjustment.elements.filter((each) => each.dx === 0 && each.dy === 0)
  const named = (each: Adjustment["elements"][number]) =>
    `\`${each.selector}\`${each.text === "" ? "" : ` ("${redactText(each.text)}")`}, ${each.box.width}×${each.box.height} at (${each.box.x}, ${each.box.y})`
  return [
    `Layout change wanted on ${maskUrl(adjustment.url)}, seen at ${adjustment.viewport.width}×${adjustment.viewport.height}.`,
    ...(moved.length === 0
      ? []
      : [
          "Move these, using the layout the page already has rather than fixed offsets:",
          ...moved.map(
            (each) => `- ${named(each)}: ${signed(each.dx)}px across, ${signed(each.dy)}px down`,
          ),
        ]),
    ...(still.length === 0
      ? []
      : [
          moved.length === 0 ? "Elements:" : "Keep these where they are:",
          ...still.map((each) => `- ${named(each)}`),
        ]),
  ].join("\n")
}

/** The same page on another server. */
export const onServer = (origin: string, path: string): string => {
  try {
    return new URL(path, origin).href
  } catch {
    return origin
  }
}

export const pathOf = (url: string): string => {
  try {
    const { pathname, search, hash } = new URL(url)
    return `${pathname}${search}${hash}`
  } catch {
    return "/"
  }
}
