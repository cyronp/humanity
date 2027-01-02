import { Schema } from "effect"

export const PageIssueKind = Schema.Literals(["all", "console", "network"])

export const PreviewAct = Schema.Union([
  Schema.Struct({ action: Schema.Literal("click"), selector: Schema.NonEmptyString }),
  Schema.Struct({ action: Schema.Literal("hover"), selector: Schema.NonEmptyString }),
  Schema.Struct({
    action: Schema.Literal("type"),
    selector: Schema.NonEmptyString,
    text: Schema.String,
  }),
  Schema.Struct({
    action: Schema.Literal("select"),
    selector: Schema.NonEmptyString,
    text: Schema.String,
  }),
  Schema.Struct({
    action: Schema.Literal("press"),
    selector: Schema.optional(Schema.String),
    key: Schema.NonEmptyString,
  }),
  Schema.Struct({ action: Schema.Literal("scroll"), selector: Schema.NonEmptyString }),
])
export type PreviewAct = typeof PreviewAct.Type

export const describePreviewAct = (act: PreviewAct): string => {
  switch (act.action) {
    case "click":
      return `Click ${act.selector}`
    case "hover":
      return `Hover over ${act.selector}`
    case "type":
      return `Type "${act.text}" in ${act.selector}`
    case "select":
      return `Choose "${act.text}" in ${act.selector}`
    case "press":
      return `Press ${act.key}${act.selector === undefined ? "" : ` in ${act.selector}`}`
    case "scroll":
      return `Scroll to ${act.selector}`
  }
}

/** How the agent answers a dialog (`confirm`, `alert`, `prompt`) its action makes the page open. */
export const DialogAnswer = Schema.Struct({
  accept: Schema.Boolean,
  text: Schema.NullOr(Schema.String),
})
export type DialogAnswer = typeof DialogAnswer.Type

export const describeDialogAnswer = (answer: DialogAnswer): string =>
  answer.accept
    ? answer.text === null
      ? "accept any dialog the page opens"
      : `answer any dialog the page opens with "${answer.text}"`
    : "dismiss any dialog the page opens"

export const PreviewAppearance = Schema.Literals(["light", "dark", "system"])
export type PreviewAppearance = typeof PreviewAppearance.Type

export const PreviewAgentAction = Schema.Union([
  Schema.TaggedStruct("Navigate", { url: Schema.String }),
  Schema.TaggedStruct("Issues", {
    since: Schema.NullOr(Schema.Int),
    kind: PageIssueKind,
    clear: Schema.Boolean,
  }),
  Schema.TaggedStruct("Screenshot", {
    selector: Schema.NullOr(Schema.String),
    fullPage: Schema.Boolean,
  }),
  Schema.TaggedStruct("Inspect", { selector: Schema.NullOr(Schema.String) }),
  Schema.TaggedStruct("Act", { act: PreviewAct, dialog: DialogAnswer }),
  Schema.TaggedStruct("Evaluate", { script: Schema.String, dialog: DialogAnswer }),
  Schema.TaggedStruct("WaitFor", {
    selector: Schema.NullOr(Schema.String),
    text: Schema.NullOr(Schema.String),
    gone: Schema.Boolean,
    timeoutMs: Schema.Int,
  }),
  Schema.TaggedStruct("Resize", {
    device: Schema.NullOr(Schema.String),
    landscape: Schema.Boolean,
    width: Schema.NullOr(Schema.Int),
    height: Schema.NullOr(Schema.Int),
    appearance: Schema.NullOr(PreviewAppearance),
  }),
  Schema.TaggedStruct("Record", { on: Schema.Boolean }),
])
export type PreviewAgentAction = typeof PreviewAgentAction.Type

export const PreviewAgentRequest = Schema.Struct({
  id: Schema.String,
  action: PreviewAgentAction,
})
export type PreviewAgentRequest = typeof PreviewAgentRequest.Type

export const PreviewAgentOutcome = Schema.Union([
  Schema.TaggedStruct("Done", {
    text: Schema.String,
    png: Schema.NullOr(Schema.String),
  }),
  Schema.TaggedStruct("Refused", { reason: Schema.String }),
])
export type PreviewAgentOutcome = typeof PreviewAgentOutcome.Type

export const PREVIEW_SCREENSHOT_PREFIX = "Screenshot saved as "

export const screenshotNameIn = (text: string): string | undefined => {
  const match = /Screenshot saved as (\S+\.png)/.exec(text)
  return match?.[1]
}

export const isScreenshotName = (name: string): boolean => /^[\w-]{1,80}\.png$/.test(name)
