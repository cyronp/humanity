import { Schema } from "effect"
import { Forge, PullRequestState } from "./PullRequest.ts"
import { CiState } from "./Telemetry.ts"

export const FORGE_REPO = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\w.-]+(?:\/[\w.-]+)+$/

export const ForgeAddress = Schema.Struct({
  forge: Forge,
  host: Schema.String,
  repo: Schema.String.check(Schema.isPattern(FORGE_REPO), Schema.isMaxLength(300)),
})
export type ForgeAddress = typeof ForgeAddress.Type

export const ForgeCardKind = Schema.Literals(["repo", "pull", "issue"])
export type ForgeCardKind = typeof ForgeCardKind.Type

export const ForgeLookup = Schema.Union([
  Schema.TaggedStruct("repo", { at: ForgeAddress }),
  Schema.TaggedStruct("item", {
    at: ForgeAddress,
    kind: Schema.Literals(["pull", "issue"]),
    number: Schema.Int.check(Schema.isGreaterThan(0)),
  }),
])
export type ForgeLookup = typeof ForgeLookup.Type

export const ForgeCard = Schema.Struct({
  forge: Forge,
  kind: ForgeCardKind,
  repo: Schema.String,
  number: Schema.NullOr(Schema.Int),
  title: Schema.String,
  url: Schema.String,
  state: Schema.NullOr(PullRequestState),
  author: Schema.NullOr(Schema.String),
  ci: Schema.NullOr(CiState),
  date: Schema.NullOr(Schema.String),
})
export type ForgeCard = typeof ForgeCard.Type
