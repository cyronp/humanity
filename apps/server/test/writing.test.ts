import { assert, describe, it } from "@effect/vitest"
import type { FileDiff } from "@humanity/contracts"
import { Effect, Ref } from "effect"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  cleanCommitMessage,
  commitMessagePrompt,
  diffText,
  draftReply,
  parsePullRequestText,
  WRITER_DENIAL,
  pullRequestPrompt,
} from "../src/agent/writing.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { git } from "./helpers.ts"
import { addProject, services, setup, waitForStatus } from "./sessionHelpers.ts"

const drafting: FakeScript = (prompt) =>
  prompt.startsWith("Write the commit message")
    ? [
        { tool: "Read", input: { file_path: "a.txt" }, output: "two" },
        { tool: "Bash", input: { command: "git commit -am wip" } },
        { text: "```\nfix: keep the fake message\n```" },
      ]
    : [{ text: "hi" }]

const file = (filePath: string, lines: ReadonlyArray<string>): FileDiff => ({
  filePath,
  kind: "modify",
  binary: false,
  hunks: [{ index: 1, oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines }],
})

describe("writing prompts", () => {
  it("puts every diff in a record, and leaves out what does not fit", () => {
    const { text, omitted } = diffText(
      [file("a.ts", ["-old", "+new"]), file("big.ts", ["+".padEnd(500, "x")])],
      100,
    )
    assert.strictEqual(omitted, 1)
    assert.include(text, "a.ts (changed)\n@@ -1,1 +1,1 @@\n-old\n+new")
    assert.include(text, "big.ts (changed)\n(diff left out, too long)")
  })

  it("asks for the repository's own commit style when it has history", () => {
    const prompt = commitMessagePrompt({
      files: [file("a.ts", ["+x"])],
      recentSubjects: ["feat: one", "fix: two"],
    })
    assert.include(prompt, "Follow the style of the repository's recent commit subjects")
    assert.include(prompt, "<record>\nfeat: one\nfix: two\n</record>")
    assert.notInclude(
      commitMessagePrompt({ files: [file("a.ts", ["+x"])], recentSubjects: [] }),
      "recent commit subjects below",
    )
  })

  it("names the base and the commits of a pull request", () => {
    const prompt = pullRequestPrompt({
      noun: "merge request",
      base: "main",
      commits: [{ subject: "feat: add x" }],
      files: [file("a.ts", ["+x"])],
    })
    assert.include(prompt, "a merge request into main")
    assert.include(prompt, "- feat: add x")
  })

  it("keeps the agent's last words after its last tool call, and reports a failed turn", () => {
    const assistant = (blocks: ReadonlyArray<unknown>) =>
      ({ _tag: "assistant", parentToolUseId: null, blocks }) as never
    const result = (isError: boolean, text: string | null) =>
      ({
        _tag: "result",
        subtype: isError ? "error" : "success",
        isError,
        text,
        durationMs: 1,
        numTurns: 1,
        costUsd: 0,
        usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
      }) as never
    assert.deepStrictEqual(
      draftReply([
        assistant([{ _tag: "text", text: "Let me look." }]),
        assistant([{ _tag: "tool_use", toolUseId: "t", toolName: "Read", input: {} }]),
        assistant([{ _tag: "text", text: "feat: add x" }]),
        result(false, "feat: add x"),
      ]),
      { _tag: "Written", text: "feat: add x" },
    )
    assert.deepStrictEqual(draftReply([result(true, "Usage limit reached.")]), {
      _tag: "Failed",
      reason: "Usage limit reached.",
    })
  })

  it("unwraps a fenced answer and splits a title from its description", () => {
    assert.strictEqual(cleanCommitMessage("```\nfix: a   \n\n\n\nbody\n```"), "fix: a\n\nbody")
    assert.deepStrictEqual(parsePullRequestText("# Title: Add x\n\nWhat it does.\n"), {
      title: "Add x",
      body: "What it does.",
    })
    assert.deepStrictEqual(parsePullRequestText("Only a title"), {
      title: "Only a title",
      body: "",
    })
  })
})

describe("writing a commit message", () => {
  it.live("writes one for the files picked, and refuses when nothing changed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "a.txt": "one\n" })
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")

        const nothing = yield* Effect.flip(sessions.writeCommitMessage(session.id))
        assert.strictEqual(nothing._tag, "NothingToCommit")

        writeFileSync(join(repo, "a.txt"), "two\n")
        writeFileSync(join(repo, "b.txt"), "new\n")
        assert.strictEqual(
          yield* sessions.writeCommitMessage(session.id, ["a.txt"]),
          "fix: keep the fake message",
        )
        const other = yield* Effect.flip(sessions.writeCommitMessage(session.id, ["c.txt"]))
        assert.strictEqual(other._tag, "NothingToCommit")
        assert.include(git(repo, "status", "--porcelain"), "a.txt")
        assert.strictEqual(git(repo, "rev-list", "--count", "HEAD").trim(), "1")

        const log = yield* FakeAgentLog
        const lastRun = Effect.map(Ref.get(log.runs), (runs) => runs.at(-1))
        assert.deepInclude(yield* lastRun, {
          provider: "claude-code",
          model: undefined,
          ephemeral: true,
          resume: undefined,
        })
        const permissions = yield* Ref.get(log.permissions)
        assert.deepInclude(
          permissions.find((entry) => entry.toolName === "Bash"),
          {
            decision: { behavior: "deny", message: WRITER_DENIAL },
          },
        )

        const preferences = yield* PreferencesService
        yield* preferences.setWriting({
          enabled: true,
          model: { provider: "claude-code", model: "sonnet" },
          effort: "high",
        })
        yield* sessions.writeCommitMessage(session.id)
        assert.deepInclude(yield* lastRun, { model: "sonnet", effort: "high" })

        const runs = (yield* Ref.get(log.runs)).length
        yield* preferences.setWriting({ enabled: false, model: null, effort: null })
        const off = yield* Effect.flip(sessions.writeCommitMessage(session.id))
        assert.strictEqual(off._tag, "WritingUnavailable")
        assert.lengthOf(yield* Ref.get(log.runs), runs)
      }).pipe(Effect.provide(services(home, drafting)))
    }),
  )
})
