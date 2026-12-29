import {
  CHECKS_OUTPUT_LINES,
  CHECKS_TIMEOUT_MS,
  type CheckSuite,
  type ChecksResult,
  type SessionId,
} from "@humanity/contracts"
import { Clock, Effect } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { runProcess } from "../process.ts"
import type { TerminalService } from "../terminal/TerminalService.ts"
import { withoutPromptLine } from "./sessionHelpers.ts"

const SHELL_READY_MS = 15_000
const SHELL_READY_POLL_MS = 100

type Terminals = TerminalService["Service"]

export const shellReady = (terminals: Terminals, terminalId: string, waitMs = SHELL_READY_MS) =>
  Effect.gen(function* () {
    const deadline = (yield* Clock.currentTimeMillis) + waitMs
    for (;;) {
      const info = yield* terminals.info(terminalId)
      if (info.integration) return true
      if (info.state === "exited") return false
      if ((yield* Clock.currentTimeMillis) >= deadline) return false
      yield* Effect.sleep(SHELL_READY_POLL_MS)
    }
  })

export const lastLines = (text: string, lines: number): string =>
  text.trimEnd().split(/\r?\n/).slice(-lines).join("\n")

export interface SuiteRunner {
  readonly terminals: Terminals
  readonly spawner: ChildProcessSpawner.ChildProcessSpawner["Service"]
  readonly cwd: string
  readonly environment: Readonly<Record<string, string>>
}

export const runSuiteInProcess = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  cwd: string,
  environment: Readonly<Record<string, string>>,
  suite: CheckSuite,
  started: number,
) =>
  runProcess(
    spawner,
    ChildProcess.make(suite.command, [], {
      cwd,
      shell: true,
      extendEnv: true,
      env: { ...environment },
    }),
  ).pipe(
    Effect.timeoutOption(CHECKS_TIMEOUT_MS),
    Effect.flatMap((ran) =>
      Effect.map(Clock.currentTimeMillis, (ended): ChecksResult => {
        if (ran._tag === "None") {
          return {
            suite: suite.name,
            terminalId: null,
            command: suite.command,
            outcome: "timeout",
            exitCode: null,
            durationMs: ended - started,
            output: "",
          }
        }
        const { stdout, stderr, exitCode } = ran.value
        return {
          suite: suite.name,
          terminalId: null,
          command: suite.command,
          outcome: exitCode === 0 ? "passed" : "failed",
          exitCode,
          durationMs: ended - started,
          output: lastLines(`${stdout}${stderr === "" ? "" : `\n${stderr}`}`, CHECKS_OUTPUT_LINES),
        }
      }),
    ),
  )

const inProcess = (runner: SuiteRunner, suite: CheckSuite, started: number) =>
  runSuiteInProcess(runner.spawner, runner.cwd, runner.environment, suite, started)

export const runSuite = (runner: SuiteRunner, sessionId: SessionId, suite: CheckSuite) =>
  Effect.gen(function* () {
    const { terminals } = runner
    const started = yield* Clock.currentTimeMillis
    const terminal = yield* terminals.open(
      { _tag: "Session", sessionId },
      { opener: "human", title: suite.name === "checks" ? "Checks" : `Check: ${suite.name}` },
    )
    const tracked = yield* shellReady(terminals, terminal.id)
    if (!tracked) {
      yield* terminals.close(terminal.id).pipe(Effect.ignore)
      return yield* inProcess(runner, suite, started)
    }
    const cursor = yield* terminals.agentCursor(terminal.id)
    yield* terminals.agentWrite(terminal.id, `${suite.command}\r`)
    const waited = yield* terminals.agentWait(terminal.id, {
      for: { _tag: "command" },
      since: cursor,
      timeoutMs: CHECKS_TIMEOUT_MS,
      maxLines: CHECKS_OUTPUT_LINES,
    })
    const ended = yield* Clock.currentTimeMillis
    const outcome =
      waited.outcome === "timeout"
        ? ("timeout" as const)
        : waited.outcome === "unsupported"
          ? ("untracked" as const)
          : waited.exitCode === 0
            ? ("passed" as const)
            : ("failed" as const)
    return {
      suite: suite.name,
      terminalId: terminal.id,
      command: suite.command,
      outcome,
      exitCode: waited.exitCode,
      durationMs: waited.outcome === "timeout" ? null : ended - started,
      output: waited.outcome === "command" ? withoutPromptLine(waited.text) : waited.text,
    } satisfies ChecksResult
  })
