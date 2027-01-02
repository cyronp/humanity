import type { TerminalOwner } from "@humanity/contracts"
import { Effect } from "effect"
import { cliCommandLine } from "../agent/cliTranscript.ts"
import { shellKindOf } from "./shells.ts"
import type { TerminalService } from "./TerminalService.ts"

export interface TerminalCommand {
  readonly title: string
  readonly executable: string
  readonly args: ReadonlyArray<string>
  readonly env: Readonly<Record<string, string>>
}

/** Opens a terminal for a command, with the line that runs it in the shell it got. */
export const openForCommand = (
  terminals: TerminalService["Service"],
  owner: TerminalOwner,
  { title, executable, args, env }: TerminalCommand,
) =>
  Effect.gen(function* () {
    const terminal = yield* terminals
      .open(owner, { opener: "human", title, env })
      .pipe(Effect.mapError((error) => `The terminal did not start: ${error.message}`))
    const shell = (yield* terminals.shells).find((each) => each.id === terminal.shell)
    const kind = shell === undefined ? undefined : shellKindOf(shell.path)
    const line = kind === undefined ? undefined : cliCommandLine(kind, executable, args)
    if (kind === undefined || line === undefined) {
      yield* terminals.close(terminal.id).pipe(Effect.ignore)
      return yield* Effect.fail(
        `${terminal.shellName} can't run ${title} here. Pick another shell in Settings, under Terminal.`,
      )
    }
    return { terminal, line, integrated: kind !== "cmd" }
  })
