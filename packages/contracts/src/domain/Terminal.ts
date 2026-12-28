import { Effect, Schema } from "effect"
import { trimTrailing } from "../text.ts"
import { ProjectId } from "./Project.ts"
import { SessionId } from "./Session.ts"

export const TerminalId = Schema.String.pipe(Schema.brand("TerminalId"))
export type TerminalId = typeof TerminalId.Type

export const TerminalOwner = Schema.TaggedUnion({
  Session: { sessionId: SessionId },
  Project: { projectId: ProjectId },
  Home: {},
})
export type TerminalOwner = typeof TerminalOwner.Type

export const terminalOwnerKey = (owner: TerminalOwner): string => {
  switch (owner._tag) {
    case "Session":
      return owner.sessionId
    case "Project":
      return `project-${owner.projectId}`
    case "Home":
      return "home"
  }
}

export const TerminalOpener = Schema.Literals(["human", "agent"])
export type TerminalOpener = typeof TerminalOpener.Type

export const TerminalState = Schema.Literals(["starting", "running", "exited", "restored"])
export type TerminalState = typeof TerminalState.Type

export const TerminalLocation = Schema.Literals(["folder", "checkout"])
export type TerminalLocation = typeof TerminalLocation.Type

export const TerminalInfo = Schema.Struct({
  id: TerminalId,
  owner: TerminalOwner,
  ordinal: Schema.Number,
  title: Schema.NullOr(Schema.String),
  opener: TerminalOpener,
  shell: Schema.String,
  shellName: Schema.String,
  cwd: Schema.String,
  location: TerminalLocation,
  state: TerminalState,
  exitCode: Schema.NullOr(Schema.Number),
  busy: Schema.NullOr(Schema.Boolean),
  busySince: Schema.NullOr(Schema.String),
  lastExitCode: Schema.NullOr(Schema.Number),
  integration: Schema.Boolean,
  urls: Schema.Array(Schema.Struct({ url: Schema.String, seenAt: Schema.String })),
  createdAt: Schema.String,
})
export type TerminalInfo = typeof TerminalInfo.Type

export const ShellInfo = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
})
export type ShellInfo = typeof ShellInfo.Type

export const TerminalAttachEvent = Schema.TaggedUnion({
  Snapshot: {
    data: Schema.String,
    seq: Schema.Number,
    cols: Schema.Number,
    rows: Schema.Number,
  },
  Output: { data: Schema.String, seq: Schema.Number },
  Exited: { exitCode: Schema.NullOr(Schema.Number) },
})
export type TerminalAttachEvent = typeof TerminalAttachEvent.Type

const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/))

export const TerminalColors = Schema.Struct({
  foreground: HexColor,
  background: HexColor,
  cursor: HexColor,
  ansi: Schema.Array(HexColor).check(Schema.isMinLength(16), Schema.isMaxLength(16)),
})
export type TerminalColors = typeof TerminalColors.Type

export const TERMINAL_FONT_SIZES = { min: 8, max: 32 } as const
export const TERMINAL_SCROLLBACK = { min: 1_000, max: 50_000 } as const
export const TERMINAL_LINE_HEIGHTS = { min: 1, max: 2 } as const

export const TerminalCursorStyle = Schema.Literals(["block", "bar", "underline"])
export type TerminalCursorStyle = typeof TerminalCursorStyle.Type

export const TerminalPreferences = Schema.Struct({
  shell: Schema.NullOr(Schema.String),
  fontSize: Schema.Int.check(
    Schema.isBetween({ minimum: TERMINAL_FONT_SIZES.min, maximum: TERMINAL_FONT_SIZES.max }),
  ),
  scrollback: Schema.Int.check(
    Schema.isBetween({ minimum: TERMINAL_SCROLLBACK.min, maximum: TERMINAL_SCROLLBACK.max }),
  ),
  fontFamily: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  lineHeight: Schema.Number.check(
    Schema.isBetween({ minimum: TERMINAL_LINE_HEIGHTS.min, maximum: TERMINAL_LINE_HEIGHTS.max }),
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
  cursorStyle: TerminalCursorStyle.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed<TerminalCursorStyle>("block")),
  ),
  cursorBlink: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  copyOnSelect: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  rightClickPaste: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  gpuAcceleration: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  shellIntegration: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  confirmClose: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
})
export type TerminalPreferences = typeof TerminalPreferences.Type

export const DEFAULT_TERMINAL_PREFERENCES: TerminalPreferences = {
  shell: null,
  fontSize: 13,
  scrollback: 5_000,
  fontFamily: null,
  lineHeight: 1,
  cursorStyle: "block",
  cursorBlink: true,
  copyOnSelect: false,
  rightClickPaste: false,
  gpuAcceleration: true,
  shellIntegration: true,
  confirmClose: true,
}

export const terminalLabel = (
  terminal: Pick<TerminalInfo, "title" | "cwd" | "ordinal">,
): string => {
  if (terminal.title !== null && terminal.title.trim() !== "") return terminal.title
  const folder = trimTrailing(terminal.cwd, "\\/").split(/[\\/]/).at(-1)
  return folder === undefined || folder === "" ? `Terminal ${terminal.ordinal}` : folder
}

export const FailedCommand = Schema.Struct({
  command: Schema.NullOr(Schema.String),
  exitCode: Schema.Number,
  cwd: Schema.String,
  output: Schema.String,
  truncated: Schema.Boolean,
})
export type FailedCommand = typeof FailedCommand.Type

export const failedCommandMessage = (failed: FailedCommand): string => {
  const longest = Math.max(2, ...[...failed.output.matchAll(/`+/g)].map((run) => run[0].length))
  const fence = "`".repeat(longest + 1)
  return [
    `This command failed with exit code ${failed.exitCode} in ${failed.cwd}:`,
    "",
    `${fence}console`,
    ...(failed.command === null ? [] : [`$ ${failed.command}`]),
    ...(failed.truncated ? ["…"] : []),
    failed.output,
    fence,
  ].join("\n")
}

export const terminalSelectionMessage = (selection: string, title: string): string => {
  const text = selection.trimEnd()
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length))
  const fence = "`".repeat(longest + 1)
  return [`From terminal ${title}:`, "", `${fence}console`, text, fence].join("\n")
}

const isHidden = (code: number) =>
  (code < 0x20 && code !== 0x0a) ||
  (code >= 0x7f && code <= 0x9f) ||
  (code >= 0x200b && code <= 0x200f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2060 && code <= 0x2069) ||
  code === 0xfeff

export const hiddenCharacterIn = (text: string): string | undefined => {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    if (isHidden(code)) return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`
  }
  return undefined
}
