import { Schema } from "effect"

export const PageIssueKind = Schema.Literals(["all", "console", "network"])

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
