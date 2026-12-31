import { spawn } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { NodeServices } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import {
  computeHunks,
  countChanges,
  currentLineNumbers,
  parseUnifiedDiff,
  toDiffLines,
  type DiffHunk,
} from "../packages/diff/src/index.ts"
import {
  ProjectId,
  SessionId,
  type ChatMessage,
  type Session,
  type SessionEvent,
  type ToolCall,
} from "../packages/contracts/src/index.ts"
import { ServerConfig } from "../apps/server/src/ServerConfig.ts"
import { DatabaseLive } from "../apps/server/src/db/Database.ts"
import { SessionRepo } from "../apps/server/src/db/SessionRepo.ts"
import { CheckpointRepo } from "../apps/server/src/db/CheckpointRepo.ts"
import { UsageRepo } from "../apps/server/src/db/UsageRepo.ts"
import { ApprovalService } from "../apps/server/src/services/ApprovalService.ts"
import { SessionEvents } from "../apps/server/src/services/SessionEvents.ts"
import { GitService } from "../apps/server/src/services/GitService.ts"
import { reduceSessionEvents, type SessionView } from "../apps/web/src/features/session/state.ts"
import { sessionFrame } from "../apps/web/src/features/session/batchEvents.ts"
import { activityOfThread } from "../apps/web/src/features/session/activity.ts"
import { transcriptItems, turnParts } from "../apps/web/src/features/chat/turns.ts"
import { childAttention } from "../apps/web/src/features/sidebar/threadTree.ts"

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)))
const JSON_OUTPUT = process.argv.includes("--json")
const CHECK_BUDGETS = process.argv.includes("--check")

const BUDGETS = {
  initialJsGzipMaxBytes: 420 * 1024,
  sessionRouteGzipMaxBytes: 220 * 1024,
  desktopDaemonMaxBytes: 2.5 * 1024 * 1024,
  desktopMainMaxBytes: 1.5 * 1024 * 1024,
} as const

const round = (n: number, digits = 2) => Number(n.toFixed(digits))
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`

const safeRm = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {}
}

interface BenchRow {
  readonly name: string
  readonly iterations: number
  readonly totalMs: number
  readonly avgMs: number
}

const benchSync = (name: string, iterations: number, fn: () => void): BenchRow => {
  fn()
  const start = performance.now()
  for (let i = 0; i < iterations; i++) fn()
  const totalMs = performance.now() - start
  return { name, iterations, totalMs: round(totalMs), avgMs: round(totalMs / iterations, 4) }
}

function measureBundles() {
  const webDist = join(ROOT, "apps/web/dist")
  const assetsDir = join(webDist, "assets")
  if (!existsSync(assetsDir)) return undefined

  const walk = (dir: string): Array<string> =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
    )
  const files = walk(webDist)
  const totalBytes = files.reduce((sum, file) => sum + statSync(file).size, 0)
  const jsFiles = files.filter((file) => file.endsWith(".js"))
  const jsBytes = jsFiles.reduce((sum, file) => sum + statSync(file).size, 0)
  const cssBytes = files
    .filter((file) => file.endsWith(".css"))
    .reduce((sum, file) => sum + statSync(file).size, 0)

  const assetNames = readdirSync(assetsDir)
  const indexJsName = assetNames.find((file) => /^index-.*\.js$/.test(file))
  const indexCssName = assetNames.find((file) => /^index-.*\.css$/.test(file))
  const sessionRouteName = assetNames.find((file) =>
    /^projects\._projectId\.sessions\._sessionId-.*\.js$/.test(file),
  )
  if (indexJsName === undefined || indexCssName === undefined || sessionRouteName === undefined) {
    return undefined
  }

  const indexJsBuf = readFileSync(join(assetsDir, indexJsName))
  const indexCssBuf = readFileSync(join(assetsDir, indexCssName))
  const sessionRouteBuf = readFileSync(join(assetsDir, sessionRouteName))

  const html = readFileSync(join(webDist, "index.html"), "utf8")
  const initialScripts = [
    ...new Set([...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]!)),
  ]
  let initialJsRawBytes = 0
  let initialJsGzipBytes = 0
  for (const name of initialScripts) {
    const buf = readFileSync(join(assetsDir, name))
    initialJsRawBytes += buf.length
    initialJsGzipBytes += gzipSync(buf, { level: 9 }).length
  }

  const daemonPath = join(ROOT, "apps/desktop/dist/daemon/main.mjs")
  const desktopMainPath = join(ROOT, "apps/desktop/dist/main.cjs")

  return {
    webDistFiles: files.length,
    webDistTotalBytes: totalBytes,
    webDistJsCount: jsFiles.length,
    webDistJsBytes: jsBytes,
    webDistCssBytes: cssBytes,
    initialJsCount: initialScripts.length,
    initialJsRawBytes,
    initialJsGzipBytes,
    indexJsName,
    indexJsRawBytes: indexJsBuf.length,
    indexJsGzipBytes: gzipSync(indexJsBuf, { level: 9 }).length,
    indexCssRawBytes: indexCssBuf.length,
    indexCssGzipBytes: gzipSync(indexCssBuf, { level: 9 }).length,
    sessionRouteRawBytes: sessionRouteBuf.length,
    sessionRouteGzipBytes: gzipSync(sessionRouteBuf, { level: 9 }).length,
    desktopDaemonBytes: existsSync(daemonPath) ? statSync(daemonPath).size : 0,
    desktopMainBytes: existsSync(desktopMainPath) ? statSync(desktopMainPath).size : 0,
  }
}

async function measureDaemon(indexJsName: string) {
  const serverEntry = join(ROOT, "apps/server/dist/main.js")
  if (!existsSync(serverEntry)) return undefined

  const home = mkdtempSync(join(tmpdir(), "humanity-perf-daemon-"))
  const port = 17000 + Math.floor(Math.random() * 10000)
  try {
    const start = performance.now()
    const child = spawn(process.execPath, [serverEntry], {
      env: {
        ...process.env,
        HUMANITY_HOME: home,
        HUMANITY_PORT: String(port),
        HUMANITY_WEB_DIST: join(ROOT, "apps/web/dist"),
        HUMANITY_EXIT_WITH_PARENT: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    })

    let coldStartMs = -1
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/auth`)
        if (res.status === 200 || res.status === 401) {
          coldStartMs = performance.now() - start
          break
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 15))
    }

    const htmlStart = performance.now()
    const htmlRes = await fetch(`http://127.0.0.1:${port}/`, {
      headers: { "accept-encoding": "gzip, br" },
    })
    const htmlBuf = await htmlRes.arrayBuffer()
    const htmlMs = performance.now() - htmlStart

    const jsStart = performance.now()
    const jsRes = await fetch(`http://127.0.0.1:${port}/assets/${indexJsName}`, {
      headers: { "accept-encoding": "gzip, br" },
    })
    const jsBuf = await jsRes.arrayBuffer()
    const jsMs = performance.now() - jsStart

    const jsCachedStart = performance.now()
    const jsCachedRes = await fetch(`http://127.0.0.1:${port}/assets/${indexJsName}`, {
      headers: { "accept-encoding": "gzip, br" },
    })
    await jsCachedRes.arrayBuffer()
    const jsCachedMs = performance.now() - jsCachedStart

    child.kill()
    await new Promise((r) => child.once("exit", r))

    return {
      coldStartMs: round(coldStartMs),
      htmlStatus: htmlRes.status,
      htmlMs: round(htmlMs),
      htmlBytes: htmlBuf.byteLength,
      jsStatus: jsRes.status,
      jsMs: round(jsMs),
      jsCachedMs: round(jsCachedMs),
      jsEncoding: jsRes.headers.get("content-encoding") ?? "none",
      jsWireBytes: Number(jsRes.headers.get("content-length") ?? jsBuf.byteLength),
    }
  } finally {
    safeRm(home)
  }
}

function measureDiff(): Array<BenchRow> {
  const bigLines: Array<string> = []
  for (let i = 0; i < 3000; i++) {
    if (i % 5 === 0) bigLines.push(` context line ${i} with some code const x = ${i};`)
    else if (i % 2 === 0) bigLines.push(`-const oldValue_${i} = computeSomething(${i}, "alpha");`)
    else bigLines.push(`+const newValue_${i} = computeSomething(${i}, "beta");`)
  }
  const bigHunk: DiffHunk = {
    index: 1,
    oldStart: 1,
    oldLines: 1800,
    newStart: 1,
    newLines: 1800,
    lines: bigLines,
  }
  const bigRows = toDiffLines(bigHunk)
  const delRows = toDiffLines({
    index: 1,
    oldStart: 1,
    oldLines: 3000,
    newStart: 1,
    newLines: 1,
    lines: [...Array.from({ length: 2999 }, (_, i) => `-line ${i}`), " context end"],
  })
  const patches = Array.from(
    { length: 50 },
    (_, f) =>
      `diff --git a/src/file${f}.ts b/src/file${f}.ts\n--- a/src/file${f}.ts\n+++ b/src/file${f}.ts\n@@ -1,50 +1,50 @@\n` +
      Array.from({ length: 50 }, (_, i) => `-const a${i} = ${i}\n+const b${i} = ${i + 1}`).join(
        "\n",
      ),
  )
  const unifiedText = patches.join("\n")
  const largeNewFile =
    Array.from({ length: 2000 }, (_, i) => `export const item_${i} = ${i} * 2;`).join("\n") + "\n"

  return [
    benchSync("diff.currentLineNumbers(3000 mixed)", 10, () => {
      currentLineNumbers(bigRows)
    }),
    benchSync("diff.currentLineNumbers(3000 deleted)", 10, () => {
      currentLineNumbers(delRows)
    }),
    benchSync("diff.toDiffLines(3000)", 50, () => {
      toDiffLines(bigHunk)
    }),
    benchSync("diff.countChanges(3000)", 200, () => {
      countChanges([bigHunk])
    }),
    benchSync("diff.parseUnifiedDiff(50 files)", 20, () => {
      parseUnifiedDiff(unifiedText)
    }),
    benchSync("diff.computeHunks('', 2000 lines)", 20, () => {
      computeHunks("", largeNewFile)
    }),
  ]
}

async function measureDatabase() {
  const home = mkdtempSync(join(tmpdir(), "humanity-perf-db-"))
  try {
    const configLayer = ServerConfig.layer({ home, port: 0 }).pipe(
      Layer.provide(NodeServices.layer),
    )
    const dbLayer = DatabaseLive.pipe(Layer.provide(configLayer))
    const fullLayer = Layer.mergeAll(
      SessionRepo.layer,
      CheckpointRepo.layer,
      UsageRepo.layer,
      ApprovalService.layer.pipe(Layer.provideMerge(SessionEvents.layer)),
    ).pipe(Layer.provideMerge(dbLayer), Layer.provide(NodeServices.layer))

    return await Effect.runPromise(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const repo = yield* SessionRepo
        const approvals = yield* ApprovalService
        const usage = yield* UsageRepo

        const projectId = ProjectId.make("proj-bench-1")
        const now = new Date().toISOString()
        yield* sql`
          INSERT INTO projects (id, name, local_path, default_branch, created_at)
          VALUES (${projectId}, 'Bench', '/tmp/bench', 'main', ${now})
        `

        const sessionIds: Array<SessionId> = []
        yield* Effect.gen(function* () {
          for (let s = 0; s < 150; s++) {
            const sid = SessionId.make(`sess-${String(s).padStart(4, "0")}`)
            sessionIds.push(sid)
            const t = new Date(Date.now() - (150 - s) * 60_000).toISOString()
            const status = s < 5 ? "running" : s < 8 ? "waiting_for_human" : "idle"
            yield* repo.insert({
              id: sid,
              projectId,
              provider: "claude-code",
              sdkSessionId: `sdk-${s}`,
              title: `Benchmark thread ${s}`,
              branch: `branch-${s}`,
              worktreePath: `/tmp/bench/wt-${s}`,
              inWorktree: true,
              model: "claude-sonnet-4-5",
              effort: null,
              accountId: null,
              autonomy: "auto",
              afterPlan: null,
              status,
              origin: "humanity",
              parentId: s > 0 && s % 5 === 0 ? sessionIds[s - 1]! : null,
              relation: null,
              forkedAtMessageId: null,
              groupId: null,
              pinnedAt: null,
              archivedAt: null,
              sidebarGroupId: null,
              unreadAt: null,
              cliSince: null,
              createdAt: t,
              updatedAt: t,
            })

            const msgCount = s < 60 ? 40 : 10
            for (let m = 0; m < msgCount; m++) {
              const mid = `msg-${s}-${m}`
              const mt = new Date(Date.now() - (150 - s) * 60_000 + m * 1000).toISOString()
              const isUser = m % 2 === 0
              const toolUseId = `tu-${s}-${m}`
              const msg: ChatMessage = {
                id: mid,
                sessionId: sid,
                createdAt: mt,
                content: isUser
                  ? {
                      _tag: "user",
                      text: `Please optimize database query performance in module ${s} step ${m}`,
                    }
                  : {
                      _tag: "assistant",
                      parentToolUseId: null,
                      blocks: [
                        {
                          _tag: "text",
                          text: `Checking performance metrics for session ${s} step ${m}`,
                        },
                        {
                          _tag: "tool_use",
                          toolUseId,
                          toolName: m % 10 === 1 ? "TodoWrite" : "Read",
                          input: { file_path: `/tmp/file${m}.ts` },
                        },
                      ],
                    },
              }
              yield* repo.insertMessage(msg, undefined)
              if (!isUser) {
                yield* repo.insertToolCall({
                  id: `tc-${s}-${m}`,
                  sessionId: sid,
                  toolUseId,
                  toolName: m % 10 === 1 ? "TodoWrite" : "Read",
                  input:
                    m % 10 === 1
                      ? { todos: [{ content: "Audit", status: "in_progress" }] }
                      : { file_path: `/tmp/file${m}.ts` },
                  output: null,
                  status: "succeeded",
                  startedAt: mt,
                  finishedAt: mt,
                })
              }
            }

            for (let sp = 0; sp < 10; sp++) {
              const st = new Date(Date.now() - (1000 - sp) * 1000).toISOString()
              const et = new Date(Date.now() - (999 - sp) * 1000).toISOString()
              yield* sql`
                INSERT INTO status_spans (session_id, project_id, status, started_at, ended_at)
                VALUES (${sid}, ${projectId}, 'running', ${st}, ${et})
              `
            }

            for (let u = 0; u < 4; u++) {
              yield* usage.recordTurn({
                id: `tu-usage-${s}-${u}`,
                sessionId: sid,
                projectId,
                provider: "claude-code",
                accountId: null,
                model: "claude-sonnet-4-5",
                usage: {
                  inputTokens: 1000,
                  outputTokens: 500,
                  cacheReadTokens: 200,
                  cacheCreationTokens: 100,
                },
                costUsd: 0.01,
                durationMs: 1200,
                endedAt: t,
              })
            }

            for (let a = 0; a < 2; a++) {
              const pending = s === 0 && a === 0
              yield* sql`
                INSERT INTO proposed_changes (id, session_id, tool_use_id, tool_name, file_path, kind, original_content, proposed_content, hunks_json, status, created_at)
                VALUES (${`pc-${s}-${a}`}, ${sid}, ${`tu-${s}-${a}`}, 'Edit', 'a.ts', 'modify', 'a', 'b', '[]', ${pending ? "pending" : "applied"}, ${t})
              `
              yield* sql`
                INSERT INTO confirmations (id, session_id, tool_use_id, tool_name, input_json, status, created_at)
                VALUES (${`cf-${s}-${a}`}, ${sid}, ${`tu-${s}-${a}`}, 'Bash', '{}', ${pending ? "pending" : "allowed"}, ${t})
              `
            }
          }
        }).pipe(sql.withTransaction)

        const targetSession = sessionIds[0]!
        const timeEffect = async (
          name: string,
          iterations: number,
          eff: Effect.Effect<unknown>,
        ): Promise<BenchRow> => {
          await Effect.runPromise(eff)
          const start = performance.now()
          for (let i = 0; i < iterations; i++) await Effect.runPromise(eff)
          const totalMs = performance.now() - start
          return {
            name,
            iterations,
            totalMs: round(totalMs),
            avgMs: round(totalMs / iterations, 4),
          }
        }

        const plans: Record<string, Array<string>> = {}
        const explain = (
          label: string,
          query: Effect.Effect<ReadonlyArray<{ readonly detail: string }>>,
        ) =>
          Effect.map(query, (rows) => {
            plans[label] = rows.map((row) => row.detail)
          })

        yield* explain(
          "sessions.listAll",
          sql`EXPLAIN QUERY PLAN SELECT * FROM sessions ORDER BY updated_at DESC, rowid DESC`,
        )
        yield* explain(
          "sessions.listByStatus",
          sql`EXPLAIN QUERY PLAN SELECT * FROM sessions WHERE status IN ('running', 'waiting_for_human')`,
        )
        yield* explain(
          "approvals.pendingChanges",
          sql`EXPLAIN QUERY PLAN SELECT * FROM proposed_changes WHERE status = 'pending' ORDER BY rowid`,
        )
        yield* explain(
          "approvals.pendingConfirmations",
          sql`EXPLAIN QUERY PLAN SELECT * FROM confirmations WHERE status = 'pending' ORDER BY rowid`,
        )
        yield* explain(
          "tool_calls.todos",
          sql`EXPLAIN QUERY PLAN SELECT * FROM tool_calls WHERE session_id = ${targetSession} AND parent_tool_use_id IS NULL AND tool_name IN ('TodoWrite') ORDER BY rowid`,
        )
        yield* explain(
          "status_spans.open",
          sql`EXPLAIN QUERY PLAN SELECT status FROM status_spans WHERE session_id = ${targetSession} AND ended_at IS NULL ORDER BY id DESC LIMIT 1`,
        )
        yield* explain(
          "turn_usage.sessionTotal",
          sql`EXPLAIN QUERY PLAN SELECT COALESCE(SUM(input_tokens), 0) FROM turn_usage WHERE session_id = ${targetSession}`,
        )
        yield* explain(
          "messages.hasProviderSwitch",
          sql`EXPLAIN QUERY PLAN SELECT id FROM messages WHERE session_id = ${targetSession} AND role = 'provider_switch' LIMIT 1`,
        )

        const results = yield* Effect.promise(async () => [
          await timeEffect("db.listAll (150 sessions)", 100, repo.listAll),
          await timeEffect(
            "db.listByStatus",
            200,
            repo.listByStatus(["running", "waiting_for_human"]),
          ),
          await timeEffect("db.transcriptPage", 100, repo.transcriptPage(targetSession)),
          await timeEffect("db.todos", 200, repo.todos(targetSession)),
          await timeEffect("db.transcriptApprovals", 200, approvals.listForSession(targetSession)),
          await timeEffect("db.listPending (approvals)", 200, approvals.listPending),
          await timeEffect(
            "db.timeSpent",
            100,
            repo.timeSpent(targetSession, new Date().toISOString()),
          ),
          await timeEffect("db.search (FTS)", 50, repo.search({ query: "optimize performance" })),
          await timeEffect("db.hasProviderSwitch", 200, repo.hasProviderSwitch(targetSession)),
          await timeEffect("db.usage.sessionTotal", 200, usage.sessionTotal(targetSession)),
        ])

        return { results, plans }
      }).pipe(Effect.provide(fullLayer)),
    )
  } finally {
    safeRm(home)
  }
}

async function measureGit(): Promise<Array<BenchRow>> {
  const repoDir = mkdtempSync(join(tmpdir(), "humanity-perf-git-"))
  try {
    const gitLayer = GitService.layer.pipe(Layer.provide(NodeServices.layer))
    return await Effect.runPromise(
      Effect.gen(function* () {
        const git = yield* GitService
        yield* git.exec(repoDir, ["init", "-q"])
        yield* git.exec(repoDir, ["config", "user.email", "bench@example.com"])
        yield* git.exec(repoDir, ["config", "user.name", "Bench"])
        mkdirSync(join(repoDir, "src"), { recursive: true })
        for (let i = 0; i < 20; i++) {
          const content =
            Array.from({ length: 200 }, (_, l) => `export const v_${i}_${l} = ${l};`).join("\n") +
            "\n"
          writeFileSync(join(repoDir, "src", `tracked_${i}.ts`), content)
        }
        yield* git.exec(repoDir, ["add", "."])
        yield* git.exec(repoDir, ["commit", "-q", "-m", "init"])

        for (let i = 0; i < 15; i++) {
          const content =
            Array.from(
              { length: 200 },
              (_, l) => `export const v_${i}_${l} = ${l % 10 === 0 ? l + 100 : l};`,
            ).join("\n") + "\n"
          writeFileSync(join(repoDir, "src", `tracked_${i}.ts`), content)
          const uContent =
            Array.from({ length: 400 }, (_, l) => `export const u_${i}_${l} = "${i}-${l}";`).join(
              "\n",
            ) + "\n"
          writeFileSync(join(repoDir, "src", `untracked_${i}.ts`), uContent)
        }

        const iterations = 5
        yield* git.diff(repoDir)
        const s1 = performance.now()
        for (let i = 0; i < iterations; i++) yield* git.diff(repoDir)
        const diffTotal = performance.now() - s1

        yield* git.diffStat(repoDir)
        const s2 = performance.now()
        for (let i = 0; i < iterations; i++) yield* git.diffStat(repoDir)
        const statTotal = performance.now() - s2

        return [
          {
            name: "git.diff (15 modified + 15 untracked 400-line files)",
            iterations,
            totalMs: round(diffTotal),
            avgMs: round(diffTotal / iterations, 2),
          },
          {
            name: "git.diffStat (15 modified + 15 untracked 400-line files)",
            iterations,
            totalMs: round(statTotal),
            avgMs: round(statTotal / iterations, 2),
          },
        ]
      }).pipe(Effect.provide(gitLayer)),
    )
  } finally {
    safeRm(repoDir)
  }
}

function measureWebLogic() {
  const sid = SessionId.make("sess-web-1")
  const pid = ProjectId.make("proj-web-1")
  const now = new Date().toISOString()

  const baseSession: Session = {
    id: sid,
    projectId: pid,
    provider: "claude-code",
    sdkSessionId: "sdk-1",
    title: "Web bench",
    branch: "main",
    worktreePath: "/tmp/wt",
    inWorktree: true,
    model: "claude-sonnet-4-5",
    effort: null,
    accountId: null,
    autonomy: "auto",
    afterPlan: null,
    status: "running",
    origin: "humanity",
    parentId: null,
    relation: null,
    forkedAtMessageId: null,
    groupId: null,
    pinnedAt: null,
    archivedAt: null,
    sidebarGroupId: null,
    unreadAt: null,
    cliSince: null,
    createdAt: now,
    updatedAt: now,
  }

  const messages: Array<ChatMessage> = []
  const toolCalls: Record<string, ToolCall> = {}
  for (let i = 0; i < 400; i++) {
    const t = new Date(Date.now() - (400 - i) * 1000).toISOString()
    if (i % 4 === 0) {
      messages.push({
        id: `m-${i}`,
        sessionId: sid,
        createdAt: t,
        content: { _tag: "user", text: `Prompt ${i}` },
      })
    } else if (i % 4 === 3) {
      messages.push({
        id: `m-${i}`,
        sessionId: sid,
        createdAt: t,
        content: {
          _tag: "result",
          subtype: "success",
          isError: false,
          durationMs: 1200,
          numTurns: 2,
        },
      })
    } else {
      const tu = `tu-${i}`
      messages.push({
        id: `m-${i}`,
        sessionId: sid,
        createdAt: t,
        content: {
          _tag: "assistant",
          parentToolUseId: null,
          blocks: [
            { _tag: "thinking", text: `Thinking about step ${i}` },
            { _tag: "tool_use", toolUseId: tu, toolName: "Bash", input: { command: `echo ${i}` } },
            { _tag: "text", text: `Completed step ${i}` },
          ],
        },
      })
      toolCalls[tu] = {
        id: `tc-${i}`,
        sessionId: sid,
        toolUseId: tu,
        toolName: "Bash",
        input: { command: `echo ${i}` },
        output: { toolUseId: tu, content: "ok", isError: false },
        status: i === 398 ? "running" : "succeeded",
        startedAt: t,
        finishedAt: i === 398 ? null : t,
      }
    }
  }

  const view: SessionView = {
    session: baseSession,
    messages,
    hasEarlier: false,
    toolCalls,
    skills: [],
    approvals: [],
    draft: "",
    thinkingDraft: "",
    error: null,
    usage: { context: null, plan: null },
    turnChanges: {},
    queued: [],
    todos: null,
    tasks: [],
    agentComments: [],
    suggestion: null,
  }

  const streamEvents: Array<SessionEvent> = []
  for (let i = 0; i < 600; i++) streamEvents.push({ _tag: "TextDelta", text: "token " })
  for (let i = 0; i < 400; i++) {
    streamEvents.push({ _tag: "ToolOutputDelta", toolUseId: "tu-398", text: "line output\n" })
  }

  // Verify draft isolation keeps stable view unchanged across 500 text/thinking deltas
  let cur = { live: view, stable: view }
  let stableDeltaUpdates = 0
  for (let i = 0; i < 500; i++) {
    const next = sessionFrame(cur, [
      i % 2 === 0 ? { _tag: "TextDelta", text: "word " } : { _tag: "ThinkingDelta", text: "hmm " },
    ])!
    if (cur.stable !== next.stable) {
      stableDeltaUpdates++
    }
    cur = next
  }

  const burst: Array<SessionEvent> = Array.from({ length: 512 }, () => ({
    _tag: "ToolOutputDelta",
    toolUseId: "tu-398",
    text: "x".repeat(512),
  }))
  const capped = sessionFrame(cur, burst)!
  const content = capped.live.toolCalls["tu-398"]?.output?.content
  if (capped.stable !== view || content !== "x".repeat(200_000)) {
    throw new Error("Tool output must update the running call without invalidating the workspace")
  }

  const sessions200: Array<Session> = Array.from({ length: 200 }, (_, i) => ({
    ...baseSession,
    id: SessionId.make(`s-${i}`),
    parentId: i > 0 && i % 4 !== 0 ? SessionId.make(`s-${Math.floor(i / 4) * 4}`) : null,
    status: i % 17 === 0 ? "waiting_for_human" : i % 11 === 0 ? "running" : "idle",
  }))

  const items = transcriptItems(messages)

  return {
    stableDeltaUpdates,
    results: [
      benchSync("web.reduceSessionEvents(1000 deltas)", 20, () => {
        reduceSessionEvents(view, streamEvents)
      }),
      benchSync("web.sessionFrame(512 output chunks at cap)", 50, () => {
        sessionFrame(capped, burst)
      }),
      benchSync("web.transcriptItems(400 msgs)", 100, () => {
        transcriptItems(messages)
      }),
      benchSync("web.turnParts(all turns in 400 msgs)", 100, () => {
        for (const item of items) {
          if (item._tag === "turn") turnParts(item.messages)
        }
      }),
      benchSync("web.activityOfThread(400 msgs, 200 tools)", 500, () => {
        activityOfThread(view)
      }),
      benchSync("web.sidebar childAttention x200 sessions", 50, () => {
        for (const session of sessions200) childAttention(session.id, sessions200)
      }),
    ],
  }
}

async function main() {
  const bundles = measureBundles()
  const daemon = bundles === undefined ? undefined : await measureDaemon(bundles.indexJsName)
  const diff = measureDiff()
  const db = await measureDatabase()
  const git = await measureGit()
  const web = measureWebLogic()

  const failures: Array<string> = []
  if (bundles !== undefined) {
    if (bundles.initialJsGzipBytes > BUDGETS.initialJsGzipMaxBytes) {
      failures.push(
        `Initial JS gzip ${kb(bundles.initialJsGzipBytes)} exceeds budget ${kb(BUDGETS.initialJsGzipMaxBytes)}`,
      )
    }
    if (bundles.sessionRouteGzipBytes > BUDGETS.sessionRouteGzipMaxBytes) {
      failures.push(
        `Session route gzip ${kb(bundles.sessionRouteGzipBytes)} exceeds budget ${kb(BUDGETS.sessionRouteGzipMaxBytes)}`,
      )
    }
    if (bundles.desktopDaemonBytes > BUDGETS.desktopDaemonMaxBytes) {
      failures.push(
        `Desktop daemon ${kb(bundles.desktopDaemonBytes)} exceeds budget ${kb(BUDGETS.desktopDaemonMaxBytes)}`,
      )
    }
    if (bundles.desktopMainBytes > BUDGETS.desktopMainMaxBytes) {
      failures.push(
        `Desktop main ${kb(bundles.desktopMainBytes)} exceeds budget ${kb(BUDGETS.desktopMainMaxBytes)}`,
      )
    }
  }
  if (daemon !== undefined && daemon.jsEncoding !== "gzip") {
    failures.push(`Expected gzip encoding for /assets/*.js, got "${daemon.jsEncoding}"`)
  }
  for (const key of [
    "sessions.listByStatus",
    "approvals.pendingChanges",
    "approvals.pendingConfirmations",
    "tool_calls.todos",
    "status_spans.open",
    "turn_usage.sessionTotal",
    "messages.hasProviderSwitch",
  ]) {
    const plan = db.plans[key] ?? []
    if (!plan.some((line) => line.includes("USING INDEX"))) {
      failures.push(`SQLite query "${key}" is not using an index: ${plan.join("; ")}`)
    }
  }
  if (web.stableDeltaUpdates !== 0) {
    failures.push(
      `Draft isolation regressed: ${web.stableDeltaUpdates} stable view invalidations across 500 text/thinking deltas`,
    )
  }

  const report = {
    timestamp: new Date().toISOString(),
    bundles,
    daemon,
    diff,
    db: db.results,
    dbPlans: db.plans,
    git,
    web: web.results,
    stableDeltaUpdates: web.stableDeltaUpdates,
    budgetFailures: failures,
  }

  if (JSON_OUTPUT) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log("\n=== Humanity Performance Report ===")
    if (bundles !== undefined) {
      console.log("\nBundles:")
      console.log(
        `  Initial JS (${bundles.initialJsCount} chunk): ${kb(bundles.initialJsRawBytes)} raw | ${kb(bundles.initialJsGzipBytes)} gzip`,
      )
      console.log(
        `  Session route:        ${kb(bundles.sessionRouteRawBytes)} raw | ${kb(bundles.sessionRouteGzipBytes)} gzip`,
      )
      console.log(
        `  Desktop bundles:      daemon ${kb(bundles.desktopDaemonBytes)} | main ${kb(bundles.desktopMainBytes)}`,
      )
    } else {
      console.log('\nBundles: skipped (run "npm run build" first)')
    }
    if (daemon !== undefined) {
      console.log("\nDaemon HTTP:")
      console.log(
        `  Cold start: ${daemon.coldStartMs} ms | /assets JS: ${kb(daemon.jsWireBytes)} (${daemon.jsEncoding}) in ${daemon.jsMs} ms (cached: ${daemon.jsCachedMs} ms)`,
      )
    }
    const printRows = (title: string, rows: ReadonlyArray<BenchRow>) => {
      console.log(`\n${title}:`)
      for (const row of rows) {
        console.log(`  ${row.name.padEnd(56)} ${String(row.avgMs).padStart(9)} ms/op`)
      }
    }
    printRows("Diff", diff)
    printRows("SQLite", db.results)
    printRows("Git", git)
    printRows("Web", web.results)
    console.log(`\nDraft isolation: ${web.stableDeltaUpdates} Workspace invalidations / 500 deltas`)
    if (failures.length > 0) {
      console.error("\nBudget / Regression Failures:")
      for (const failure of failures) console.error(`  - ${failure}`)
    } else {
      console.log("\nAll performance budgets and SQLite index plans passed.")
    }
  }

  if (CHECK_BUDGETS && failures.length > 0) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
