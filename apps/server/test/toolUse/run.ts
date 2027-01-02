/**
 * Gives each case to the Claude Code installed here and grades what it does. It uses the account
 * Claude Code is signed in to, so it counts toward that account's usage: nothing runs it on its own.
 *
 *   npm run eval:tools -- --case dark-screenshot --times 3 --model sonnet
 */
import { query } from "@anthropic-ai/claude-agent-sdk"
import { HUMANITY_MCP_SERVER, parseMcpToolName } from "@humanity/contracts"
import { Effect } from "effect"
import { randomBytes } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { text } from "node:stream/consumers"
import { parseArgs } from "node:util"
import { findLaunch, systemLocateOptions } from "../../src/agent/installedCli.ts"
import { systemPromptAppend, workspaceContext } from "../../src/agent/instructions.ts"
import { claudeExecutable } from "../../src/claude/ClaudeCode.ts"
import { answerMcp, MCP_PATH } from "../../src/mcp/HumanityMcp.ts"
import { TOOL_USE_CASES, type ToolUseCase } from "./cases.ts"
import { grade } from "./grade.ts"
import { makeWorld, type World } from "./world.ts"

const MAX_TURNS = 15
const READS = ["Read", "Glob", "Grep"]
const OTHERS = ["Bash", "Edit", "Write"]

const serve = async (world: World) => {
  const token = randomBytes(24).toString("hex")
  const server = createServer((request, response) => {
    void (async () => {
      if (request.headers.authorization !== `Bearer ${token}` || request.method !== "POST") {
        response.writeHead(request.method === "POST" ? 401 : 405).end()
        return
      }
      const reply = await Effect.runPromise(
        answerMcp(world.tools, JSON.parse(await text(request)) as unknown),
      )
      response.writeHead(reply.status, { "content-type": "application/json" })
      response.end(reply.body === undefined ? undefined : JSON.stringify(reply.body))
    })().catch(() => response.writeHead(500).end())
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}${MCP_PATH}`,
    headers: { Authorization: `Bearer ${token}` },
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

const makeProject = async () => {
  const folder = await mkdtemp(join(tmpdir(), "humanity-tool-use-"))
  await writeFile(
    join(folder, "package.json"),
    JSON.stringify({ name: "acme-reports", scripts: { dev: "vite", test: "vitest run" } }, null, 2),
  )
  await writeFile(join(folder, "README.md"), "# Acme reports\n\nA dashboard of weekly revenue.\n")
  return folder
}

const attempt = async (each: ToolUseCase, executable: string, model: string | undefined) => {
  const world = makeWorld(each.replies)
  const folder = await makeProject()
  const server = await serve(world)
  try {
    let failure: string | undefined
    for await (const message of query({
      prompt: each.prompt,
      options: {
        cwd: folder,
        pathToClaudeCodeExecutable: executable,
        ...(model === undefined ? {} : { model }),
        maxTurns: MAX_TURNS,
        permissionMode: "default",
        persistSession: false,
        settingSources: [],
        strictMcpConfig: true,
        tools: [...READS, ...OTHERS],
        allowedTools: [`mcp__${HUMANITY_MCP_SERVER}`],
        canUseTool: () => Promise.resolve({ behavior: "deny", message: "Nothing else may run." }),
        hooks: {
          PreToolUse: [
            {
              hooks: [
                (input) => {
                  if (input.hook_event_name !== "PreToolUse") return Promise.resolve({})
                  const { tool_name: name, tool_input: given } = input
                  // The world writes down Humanity's own tools as they arrive.
                  if (parseMcpToolName(name)?.server === HUMANITY_MCP_SERVER) {
                    return Promise.resolve({})
                  }
                  world.note(name, given)
                  if (READS.includes(name)) return Promise.resolve({})
                  return Promise.resolve({
                    hookSpecificOutput: {
                      hookEventName: "PreToolUse",
                      permissionDecision: "deny",
                      permissionDecisionReason: "The human denied this. Stop here.",
                    },
                  })
                },
              ],
              onFailure: "block",
            },
          ],
        },
        mcpServers: {
          [HUMANITY_MCP_SERVER]: { type: "http", url: server.url, headers: server.headers },
        },
        systemPrompt: {
          type: "preset",
          preset: "claude_code",
          append: systemPromptAppend(
            true,
            workspaceContext({
              autonomy: "auto",
              folder,
              branch: "fix/seven-day-range",
              inWorktree: false,
              defaultBranch: "main",
              checks: ["test"],
              sensitivePaths: [],
            }),
          ),
        },
      },
    })) {
      if (message.type === "result" && message.subtype !== "success") failure = message.subtype
      if (message.type === "result" && message.subtype === "success" && message.is_error) {
        failure = message.result
      }
    }
    // Running out of turns is the agent's doing, and its calls say why.
    if (failure !== undefined && failure !== "error_max_turns") throw new Error(failure)
    return { calls: world.calls, problems: grade(world.calls, each.expect, world.has) }
  } finally {
    server.close()
    await rm(folder, { recursive: true, force: true })
  }
}

const fail = (reason: string) => {
  console.error(reason)
  process.exitCode = 1
}

const main = async () => {
  const { values } = parseArgs({
    options: {
      case: { type: "string", multiple: true },
      times: { type: "string", default: "1" },
      model: { type: "string" },
    },
  })
  const times = Number(values.times)
  if (!Number.isInteger(times) || times < 1) return fail("--times takes a whole number from 1.")
  const unknown = (values.case ?? []).filter((id) => !TOOL_USE_CASES.some((each) => each.id === id))
  if (unknown.length > 0) {
    return fail(
      `No case ${unknown.join(", ")}. There are: ${TOOL_USE_CASES.map((each) => each.id).join(", ")}.`,
    )
  }
  const launch = findLaunch("claude", systemLocateOptions())
  if (launch === undefined) return fail("Claude Code is not installed.")

  let failed = 0
  for (const each of TOOL_USE_CASES) {
    if (values.case !== undefined && !values.case.includes(each.id)) continue
    for (let time = 1; time <= times; time++) {
      const { calls, problems } = await attempt(each, claudeExecutable(launch), values.model)
      console.log(
        `${problems.length === 0 ? "pass" : "FAIL"}  ${each.id}${times === 1 ? "" : ` (${time})`}`,
      )
      if (problems.length === 0) continue
      failed++
      console.log(`      ${each.rule}`)
      for (const problem of problems) console.log(`      ${problem}`)
      console.log(`      It called: ${calls.map((call) => call.tool).join(", ") || "nothing"}`)
    }
  }
  process.exitCode = failed === 0 ? 0 : 1
}

await main().catch((cause: unknown) => fail(cause instanceof Error ? cause.message : String(cause)))
