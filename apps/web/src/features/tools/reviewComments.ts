import { type AgentComment, REVIEW_TOOL_NAMES, humanityTool } from "@humanity/contracts"

export type LeftComment = Pick<AgentComment, "path" | "line" | "side" | "body">

const [COMMENT, RESOLVE] = REVIEW_TOOL_NAMES.map(humanityTool)

export const COMMENT_TOOL = COMMENT

export const RESOLVE_TOOL = RESOLVE

const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

export const commentsIn = (input: unknown): ReadonlyArray<LeftComment> => {
  const { comments } = fieldsOf(input)
  if (!Array.isArray(comments)) return []
  return comments.flatMap((comment: unknown) => {
    const { path, line, body, removed } = fieldsOf(comment)
    return typeof path === "string" && typeof line === "number" && typeof body === "string"
      ? [{ path, line, side: removed === true ? "old" : "new", body: body.trim() } as const]
      : []
  })
}

export const leftCount = (output: string | undefined): number =>
  Number(/^Left (\d+) comments?/.exec(output ?? "")?.[1] ?? 0)

export const resolvedCount = (output: string | undefined): number =>
  Number(/^Resolved (\d+) comments?/.exec(output ?? "")?.[1] ?? 0)
