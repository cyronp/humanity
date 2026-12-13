import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  acpCliEntries,
  acpUserTurns,
  claudeCliEntries,
  cliCommandLine,
  codexCliEntries,
} from "../src/agent/cliTranscript.ts"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { setCliOverrides } from "../src/agent/installedCli.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { makeFakePtyHost } from "../src/terminal/PtyHost.ts"
import { addProject, contents, services, setup, waitForStatus } from "./sessionHelpers.ts"

const messages = (sessionId: string) =>
  Effect.map(contents(sessionId), (snapshot) => snapshot.messages.map((message) => message.content))

const line = (entry: unknown) => `${JSON.stringify(entry)}\n`

const userLine = (text: string, timestamp: string) =>
  line({ type: "user", timestamp, message: { role: "user", content: text } })

const assistantLine = (content: ReadonlyArray<unknown>, timestamp: string) =>
  line({ type: "assistant", timestamp, message: { role: "assistant", content } })

const toolResultLine = (id: string, output: string, timestamp: string) =>
  line({
    type: "user",
    timestamp,
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: id, content: output }],
    },
  })

describe("reading a CLI's turns", () => {
  it("reads Claude Code's new lines and leaves a line still being written", () => {
    const before = userLine("old", "2026-12-13T10:00:00.000Z")
    const text =
      before +
      userLine("run the tests", "2026-12-13T10:01:00.000Z") +
      assistantLine([{ type: "text", text: "On it." }], "2026-12-13T10:01:05.000Z") +
      '{"type":"assistant","mess'
    const read = claudeCliEntries(text, 1)
    assert.deepStrictEqual(
      read.entries.map((entry) => entry.content._tag),
      ["user", "assistant"],
    )
    assert.strictEqual(read.done, 3)
    assert.strictEqual(read.entries[0]?.at, "2026-12-13T10:01:00.000Z")
    assert.deepStrictEqual(claudeCliEntries(text, 3).entries, [])
  })

  it("reads Codex's finished turns after the ones Humanity had", () => {
    const turn = (id: string, status: string, text: string) => ({
      id,
      status,
      items: [
        {
          type: "userMessage",
          id: `${id}-u`,
          content: [{ type: "text", text }],
          startedAtMs: 1_800_000_000_000,
        },
        { type: "agentMessage", id: `${id}-a`, text: `Answer to ${text}` },
        {
          type: "commandExecution",
          id: `${id}-c`,
          command: "npm test",
          cwd: "/repo",
          aggregatedOutput: "ok",
          exitCode: 0,
          status: "completed",
        },
      ],
    })
    const turns = [
      turn("t1", "completed", "first"),
      turn("t2", "completed", "second"),
      turn("t3", "inProgress", "third"),
    ]
    const read = codexCliEntries(turns, 1)
    assert.strictEqual(read.done, 2)
    const tags = read.entries.map((entry) => entry.content._tag)
    assert.deepStrictEqual(tags, ["user", "assistant", "assistant", "tool_results"])
    const first = read.entries[0]?.content
    assert.deepStrictEqual(first, { _tag: "user", text: "second" })
    assert.strictEqual(read.entries[0]?.at, new Date(1_800_000_000_000).toISOString())
  })

  it("reads an ACP agent's replay after the user turns Humanity had", () => {
    const chunk = (sessionUpdate: string, text: string) => ({
      sessionUpdate,
      content: { type: "text", text },
    })
    const updates = [
      chunk("user_message_chunk", "first"),
      chunk("agent_message_chunk", "One."),
      chunk("user_message_chunk", "sec"),
      chunk("user_message_chunk", "ond"),
      chunk("agent_thought_chunk", "Thinking"),
      { sessionUpdate: "tool_call", toolCallId: "c1", title: "ls", kind: "execute" },
      { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" },
      chunk("agent_message_chunk", "Two."),
    ]
    assert.strictEqual(acpUserTurns(updates), 2)
    const read = acpCliEntries(updates, 1)
    assert.strictEqual(read.done, 2)
    assert.deepStrictEqual(
      read.entries.map((entry) => entry.content),
      [
        { _tag: "user", text: "second" },
        {
          _tag: "assistant",
          blocks: [{ _tag: "thinking", text: "Thinking" }],
          parentToolUseId: null,
        },
        {
          _tag: "assistant",
          blocks: [
            { _tag: "tool_use", toolUseId: "c1", toolName: "Bash", input: { command: "ls" } },
          ],
          parentToolUseId: null,
        },
        {
          _tag: "tool_results",
          results: [{ toolUseId: "c1", content: "", isError: false }],
          parentToolUseId: null,
        },
        { _tag: "assistant", blocks: [{ _tag: "text", text: "Two." }], parentToolUseId: null },
      ],
    )
  })

  it("writes the command line for each kind of shell", () => {
    const args = ["--resume", "abc"]
    assert.strictEqual(cliCommandLine("pwsh", "claude", args), "claude --resume abc")
    assert.strictEqual(
      cliCommandLine("powershell", "C:\\Program Files\\codex\\codex.exe", ["resume", "it's"]),
      "& 'C:\\Program Files\\codex\\codex.exe' resume 'it''s'",
    )
    assert.strictEqual(
      cliCommandLine("bash", "C:\\Users\\me\\.local\\bin\\claude.exe", args),
      "'C:\\Users\\me\\.local\\bin\\claude.exe' --resume abc",
    )
    assert.strictEqual(
      cliCommandLine("zsh", "/opt/my cli/agy", ["--conversation", "abc"]),
      "'/opt/my cli/agy' --conversation abc",
    )
    assert.strictEqual(
      cliCommandLine("cmd", "C:\\Program Files\\claude.cmd", args),
      '"C:\\Program Files\\claude.cmd" --resume abc',
    )
    assert.isUndefined(cliCommandLine("cmd", "C:\\100%\\claude.cmd", args))
    assert.isUndefined(cliCommandLine("wsl", "claude", args))
  })
})

const script: FakeScript = () => [{ text: "Done." }]

const osc = (payload: string) => `\x1b]${payload}\x07`

const fakeShell = () =>
  makeFakePtyHost({
    onSpawn: (pty) => void setTimeout(() => pty.print(`${osc("133;A")}$ `), 0),
    onWrite: (pty, data) => {
      if (data.endsWith("\r")) pty.print(`${data.slice(0, -1)}\r\n${osc("133;C")}`)
    },
  })

const quitCli = (pty: { readonly print: (data: string) => void }) =>
  pty.print(`${osc("133;D;0")}${osc("133;A")}$ `)

const claudeSession = (home: string, worktreePath: string, sdkSessionId: string) => {
  const folder = join(home, "claude-cli", "projects", worktreePath.replace(/[^A-Za-z0-9]/g, "-"))
  mkdirSync(folder, { recursive: true })
  const file = join(folder, `${sdkSessionId}.jsonl`)
  writeFileSync(file, userLine("hello", "2026-12-13T09:00:00.000Z"))
  return file
}

describe("continuing a thread in its CLI", () => {
  it.live("hands the thread to Claude Code, shows its turns and takes it back", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const shell = fakeShell()
      yield* Effect.addFinalizer(() => Effect.sync(() => setCliOverrides({})))
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        const started = yield* sessions.get(session.id)
        const sdkSessionId = started.sdkSessionId
        assert.isString(sdkSessionId)
        if (sdkSessionId === null) return

        const file = claudeSession(home, started.worktreePath, sdkSessionId)
        setCliOverrides({ claude: process.execPath })

        const terminal = yield* sessions.handToCli(session.id)
        assert.strictEqual(terminal.opener, "human")
        assert.isString((yield* sessions.get(session.id)).cliSince)
        const pty = shell.spawned.at(-1)
        const typed = pty?.written.join("") ?? ""
        assert.include(typed, "--resume")
        assert.include(typed, sdkSessionId)
        assert.strictEqual((yield* sessions.handToCli(session.id)).id, terminal.id)

        const later = new Date(Date.now() + 60_000).toISOString()
        appendFileSync(
          file,
          userLine("now fix the bug", later) +
            assistantLine(
              [{ type: "tool_use", id: "toolu_cli", name: "Bash", input: { command: "npm test" } }],
              later,
            ) +
            toolResultLine("toolu_cli", "1 passed", later) +
            assistantLine([{ type: "text", text: "Fixed in the CLI." }], later),
        )
        assert.strictEqual(yield* sessions.syncFromCli(session.id), 4)
        const synced = yield* messages(session.id)
        assert.deepInclude(synced, { _tag: "user", text: "now fix the bug", fromCli: true })
        assert.deepInclude(synced, { _tag: "cli_handoff", provider: "claude-code", back: false })
        assert.deepInclude(synced, {
          _tag: "assistant",
          blocks: [{ _tag: "text", text: "Fixed in the CLI." }],
          parentToolUseId: null,
        })
        assert.strictEqual(yield* sessions.syncFromCli(session.id), 0)

        appendFileSync(file, userLine("one more", later))
        let watched = false
        for (let attempt = 0; attempt < 80 && !watched; attempt++) {
          yield* Effect.sleep("100 millis")
          watched = (yield* messages(session.id)).some(
            (content) => content._tag === "user" && content.text === "one more",
          )
        }
        assert.isTrue(watched, "the watcher reads the new line")

        yield* sessions.sendMessage(session.id, "back here")
        yield* waitForStatus(session.id, "idle")
        const back = yield* sessions.get(session.id)
        assert.isNull(back.cliSince ?? null)
        assert.isTrue(pty?.killed, "sending a message closes the CLI's terminal")
        assert.deepInclude(yield* messages(session.id), {
          _tag: "cli_handoff",
          provider: "claude-code",
          back: true,
          turns: 2,
        })
      }).pipe(
        Effect.provide(
          services(home, script, undefined, undefined, undefined, undefined, shell.layer),
        ),
      )
    }),
  )

  it.live("takes the thread back when the CLI quits, and keeps its terminal", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const shell = fakeShell()
      yield* Effect.addFinalizer(() => Effect.sync(() => setCliOverrides({})))
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        const started = yield* sessions.get(session.id)
        if (started.sdkSessionId === null) return assert.fail("the thread has a session")
        claudeSession(home, started.worktreePath, started.sdkSessionId)
        setCliOverrides({ claude: process.execPath })

        yield* sessions.handToCli(session.id)
        const pty = shell.spawned.at(-1)
        if (pty === undefined) return assert.fail("a terminal was opened")
        quitCli(pty)
        let back = false
        for (let attempt = 0; attempt < 50 && !back; attempt++) {
          yield* Effect.sleep("100 millis")
          back = (yield* sessions.get(session.id)).cliSince == null
        }
        assert.isTrue(back, "quitting the CLI takes the thread back")
        assert.isFalse(pty.killed, "the terminal stays, showing what the CLI printed")
      }).pipe(
        Effect.provide(
          services(home, script, undefined, undefined, undefined, undefined, shell.layer),
        ),
      )
    }),
  )

  it.live("refuses a thread that has no session yet or a provider it can't continue", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id })
        const refused = yield* Effect.flip(sessions.handToCli(session.id))
        assert.strictEqual(refused._tag, "CliOpenUnavailable")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
