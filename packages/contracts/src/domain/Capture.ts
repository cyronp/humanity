import { Effect, Schema } from "effect"
import { AttachmentUpload } from "./Attachment.ts"
import { maskUrl } from "./Redact.ts"
import { SessionId } from "./Session.ts"

export const CaptureRect = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
})
export type CaptureRect = typeof CaptureRect.Type

export const CaptureFrame = Schema.Struct({
  url: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  scale: Schema.Number,
  scrollX: Schema.Number,
  scrollY: Schema.Number,
})
export type CaptureFrame = typeof CaptureFrame.Type

export const CaptureRole = Schema.Literals(["before", "after", "step"])
export type CaptureRole = typeof CaptureRole.Type

export const Capture = Schema.Struct({
  id: Schema.String,
  sessionId: SessionId,
  /** The before and after of one screen share it. */
  pairId: Schema.String,
  role: CaptureRole,
  label: Schema.String,
  frame: CaptureFrame,
  /** Added by hand, so its frame is what the human said and not what was measured. */
  manual: Schema.Boolean,
  masks: Schema.Array(CaptureRect),
  consoleErrors: Schema.Int,
  networkErrors: Schema.Int,
  createdAt: Schema.String,
})
export type Capture = typeof Capture.Type

export const CaptureDraft = Schema.Struct({
  pairId: Schema.String.check(Schema.isMaxLength(64)),
  role: CaptureRole,
  label: Schema.String.check(Schema.isMaxLength(200)),
  frame: CaptureFrame,
  manual: Schema.Boolean,
  consoleErrors: Schema.Int,
  networkErrors: Schema.Int,
  image: AttachmentUpload,
})
export type CaptureDraft = typeof CaptureDraft.Type

export const MAX_CAPTURE_MASKS = 20

/** Why a before and an after can't be compared pixel by pixel. */
export const frameMismatches = (
  before: CaptureFrame,
  after: CaptureFrame,
): ReadonlyArray<string> => {
  const route = (url: string) => {
    try {
      const { pathname, search } = new URL(url)
      return `${pathname}${search}`
    } catch {
      return url
    }
  }
  const mismatches: Array<string> = []
  if (route(before.url) !== route(after.url)) mismatches.push("Different pages")
  if (before.width !== after.width || before.height !== after.height) {
    mismatches.push(
      `Different sizes: ${before.width}×${before.height} and ${after.width}×${after.height}`,
    )
  }
  if (before.scale !== after.scale) mismatches.push("Different scales")
  if (before.scrollX !== after.scrollX || before.scrollY !== after.scrollY) {
    mismatches.push("Different scroll positions")
  }
  return mismatches
}

export interface PixelImage {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

const DIFFERENCE_THRESHOLD = 24

/** What changed between two pictures of one size, leaving the masked regions out. */
export const comparePixels = (
  before: PixelImage,
  after: PixelImage,
  masks: ReadonlyArray<CaptureRect>,
): { readonly changed: number; readonly compared: number; readonly image: PixelImage } => {
  const width = Math.min(before.width, after.width)
  const height = Math.min(before.height, after.height)
  const data = new Uint8ClampedArray(width * height * 4)
  let changed = 0
  let compared = 0
  for (let y = 0; y < height; y++) {
    const across = masks.filter((mask) => y >= mask.y && y < mask.y + mask.height)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const a = (y * before.width + x) * 4
      const b = (y * after.width + x) * 4
      if (across.some((mask) => x >= mask.x && x < mask.x + mask.width)) {
        data.set([120, 120, 120, 255], at)
        continue
      }
      compared += 1
      let furthest = 0
      for (let channel = 0; channel < 4; channel++) {
        furthest = Math.max(
          furthest,
          Math.abs((before.data[a + channel] ?? 0) - (after.data[b + channel] ?? 0)),
        )
      }
      if (furthest > DIFFERENCE_THRESHOLD) {
        changed += 1
        data.set([239, 68, 68, 255], at)
      } else {
        const gray =
          ((after.data[b] ?? 0) + (after.data[b + 1] ?? 0) + (after.data[b + 2] ?? 0)) / 3
        const faded = 255 - (255 - gray) * 0.25
        data.set([faded, faded, faded, 255], at)
      }
    }
  }
  return { changed, compared, image: { width, height, data } }
}

export const VisualStep = Schema.Union([
  Schema.TaggedStruct("Navigate", { path: Schema.String }),
  Schema.TaggedStruct("Click", {
    selector: Schema.String,
    label: Schema.String,
    /** It may change something: submit, delete, pay. It asks before every replay. */
    sideEffect: Schema.Boolean,
  }),
  Schema.TaggedStruct("Visible", { selector: Schema.String, label: Schema.String }),
  Schema.TaggedStruct("Text", { selector: Schema.String, text: Schema.String }),
  Schema.TaggedStruct("NoOverlap", {
    selectors: Schema.Array(Schema.String),
    label: Schema.String,
  }),
])
export type VisualStep = typeof VisualStep.Type

export const MAX_FLOW_STEPS = 60

export const VisualFlow = Schema.Struct({
  id: Schema.String,
  sessionId: SessionId,
  name: Schema.String,
  steps: Schema.Array(VisualStep),
  updatedAt: Schema.String,
})
export type VisualFlow = typeof VisualFlow.Type

export const FlowOutcome = Schema.Literals(["passed", "failed", "stopped"])
export type FlowOutcome = typeof FlowOutcome.Type

export const FlowResultDraft = Schema.Struct({
  flowId: Schema.String,
  viewport: Schema.String,
  outcome: FlowOutcome,
  /** The step that failed or stopped it. */
  step: Schema.NullOr(Schema.Int),
  detail: Schema.String.check(Schema.isMaxLength(2_000)),
  captureId: Schema.NullOr(Schema.String),
  consoleErrors: Schema.Int,
  networkErrors: Schema.Int,
})
export type FlowResultDraft = typeof FlowResultDraft.Type

export const FlowResult = Schema.Struct({
  ...FlowResultDraft.fields,
  id: Schema.String,
  flowName: Schema.String,
  /** The code changed after it ran. */
  freshness: Schema.Literals(["current", "outdated", "unknown"]).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("unknown" as const)),
  ),
  createdAt: Schema.String,
})
export type FlowResult = typeof FlowResult.Type

export const VisualEvidence = Schema.Struct({
  captures: Schema.Array(Capture),
  flows: Schema.Array(VisualFlow),
  results: Schema.Array(FlowResult),
})
export type VisualEvidence = typeof VisualEvidence.Type

const RISKY_WORDS =
  /\b(delete|remove|destroy|erase|reset|clear|buy|pay|purchase|order|checkout|subscribe|send|submit|publish|post|save|confirm|invite|transfer|deploy|merge|log ?out|sign ?out|unsubscribe|revoke|disable|excluir|enviar|salvar|pagar|comprar)\b/i

export interface ClickedElement {
  readonly selector: string
  readonly label: string
  readonly tag: string
  readonly type: string
  readonly role: string
  readonly inForm: boolean
}

/** A click that may change something on the server. When unsure, it does. */
export const mayHaveSideEffects = (element: ClickedElement): boolean => {
  const tag = element.tag.toLowerCase()
  const type = element.type.toLowerCase()
  if (type === "submit" || type === "image") return true
  if (tag === "button" && element.inForm && type !== "button") return true
  return RISKY_WORDS.test(element.label)
}

const SENSITIVE_FIELD = /passw|secret|token|otp|cvv|cvc|card|ssn|security.?code/i

export const isSensitiveField = (element: ClickedElement & { readonly name: string }): boolean =>
  element.type.toLowerCase() === "password" ||
  SENSITIVE_FIELD.test(`${element.name} ${element.label} ${element.selector}`)

export const clickStepOf = (
  element: ClickedElement & { readonly name: string },
): VisualStep | undefined =>
  isSensitiveField(element)
    ? undefined
    : {
        _tag: "Click",
        selector: element.selector,
        label: element.label.slice(0, 120),
        sideEffect: mayHaveSideEffects(element),
      }

export const routeOf = (url: string): string => {
  try {
    const parsed = new URL(maskUrl(url))
    return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/"
  } catch {
    return "/"
  }
}

export interface MeasuredBox extends CaptureRect {
  readonly selector: string
}

/** The pairs of boxes that cover each other by more than a rounding error. */
export const overlapsIn = (
  boxes: ReadonlyArray<MeasuredBox>,
): ReadonlyArray<{ readonly a: string; readonly b: string; readonly area: number }> =>
  boxes.flatMap((a, index) =>
    boxes.slice(index + 1).flatMap((b) => {
      const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
      return width > 1 && height > 1
        ? [{ a: a.selector, b: b.selector, area: Math.round(width * height) }]
        : []
    }),
  )

export const describeStep = (step: VisualStep): string => {
  switch (step._tag) {
    case "Navigate":
      return `Open ${step.path}`
    case "Click":
      return `Click ${step.label || step.selector}`
    case "Visible":
      return `${step.label || step.selector} is visible`
    case "Text":
      return `${step.selector} says "${step.text}"`
    case "NoOverlap":
      return `${step.label || step.selectors.join(", ")} do not overlap`
  }
}
