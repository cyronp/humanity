import { fileURLToPath, pathToFileURL } from "node:url"
import { DatabaseSync } from "node:sqlite"
import { type CliUsageRow, isoTime } from "./cliUsageRow.ts"
import { bytesAt, numberAt, textAt } from "./protobuf.ts"

const USER_STEP = 14
const ANSWER_STEP = 15

const GENERATION = {
  usage: [1, 4],
  seconds: [1, 9, 4, 1],
  model: [1, 19],
} as const
const USAGE = { input: 2, output: 3, cacheWrite: 4, cacheRead: 5, response: 11 } as const
const STEP = { seconds: [1, 1], response: [9, USAGE.response] } as const
const TRAJECTORY = { folder: [1, 1], seconds: [2, 1] } as const

const folderOf = (uri: string | undefined): string | null => {
  if (uri === undefined) return null
  try {
    return fileURLToPath(uri)
  } catch {
    return null
  }
}

export const readAntigravityUsage = (
  path: string,
  conversationId: string,
): ReadonlyArray<CliUsageRow> => {
  const url = pathToFileURL(path)
  url.searchParams.set("immutable", "1")
  const database = new DatabaseSync(url, { readOnly: true })
  const blobs = (query: string, ...values: ReadonlyArray<number>): ReadonlyArray<Uint8Array> =>
    database
      .prepare(query)
      .all(...values)
      .flatMap((row) => (row["data"] instanceof Uint8Array ? [row["data"]] : []))
  try {
    const steps = "SELECT metadata AS data FROM steps WHERE step_type = ? ORDER BY idx"
    const answeredAt = new Map<string, number>()
    for (const step of blobs(steps, ANSWER_STEP)) {
      const response = textAt(step, ...STEP.response)
      const seconds = numberAt(step, ...STEP.seconds)
      if (response !== undefined && seconds !== undefined) answeredAt.set(response, seconds)
    }
    const prompts = blobs(steps, USER_STEP).flatMap((step) => numberAt(step, ...STEP.seconds) ?? [])
    const [trajectory] = blobs("SELECT data FROM trajectory_metadata_blob LIMIT 1")
    const folder = folderOf(
      trajectory === undefined ? undefined : textAt(trajectory, ...TRAJECTORY.folder),
    )

    let seconds = trajectory === undefined ? undefined : numberAt(trajectory, ...TRAJECTORY.seconds)
    let model: string | null = null
    let counted = 0
    const rows: Array<CliUsageRow> = []
    for (const [index, generation] of blobs(
      "SELECT data FROM gen_metadata ORDER BY idx",
    ).entries()) {
      const usage = bytesAt(generation, ...GENERATION.usage)
      if (usage === undefined) continue
      model = textAt(generation, ...GENERATION.model) ?? model
      seconds =
        numberAt(generation, ...GENERATION.seconds) ??
        answeredAt.get(textAt(usage, USAGE.response) ?? "") ??
        seconds
      const endedAt = seconds === undefined ? undefined : isoTime(seconds * 1_000)
      if (seconds === undefined || endedAt === undefined) continue
      const now = seconds
      const asked = prompts.filter((prompt) => prompt <= now).length
      rows.push({
        id: `antigravity:${conversationId}:${index}`,
        provider: "antigravity",
        conversationId,
        folder,
        model,
        inputTokens: numberAt(usage, USAGE.input) ?? 0,
        outputTokens: numberAt(usage, USAGE.output) ?? 0,
        cacheReadTokens: numberAt(usage, USAGE.cacheRead) ?? 0,
        cacheCreationTokens: numberAt(usage, USAGE.cacheWrite) ?? 0,
        turns: Math.max(0, asked - counted),
        endedAt,
      })
      counted = Math.max(counted, asked)
    }
    return rows
  } finally {
    database.close()
  }
}
