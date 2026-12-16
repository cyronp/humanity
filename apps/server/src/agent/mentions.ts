import { realpath, stat } from "node:fs/promises"
import { relative, resolve } from "node:path"
import { Effect } from "effect"
import { isInsideDir } from "../paths.ts"
import type { AgentUserMessage } from "./AgentRunner.ts"

export interface MentionedFile {
  readonly path: string
  readonly name: string
  readonly folder: boolean
}

export const mentionedFiles = (
  cwd: string,
  mentions: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<MentionedFile>> =>
  Effect.promise(async () => {
    if (mentions.length === 0) return []
    const root = await realpath(cwd).catch(() => undefined)
    if (root === undefined) return []
    const found = new Map<string, MentionedFile>()
    for (const name of mentions) {
      const target = await realpath(resolve(root, name)).catch(() => undefined)
      if (target === undefined || found.has(target) || !isInsideDir(root, target)) continue
      const kind = await stat(target).then(
        (info) => (info.isFile() ? "file" : info.isDirectory() ? "folder" : undefined),
        () => undefined,
      )
      if (kind !== undefined) found.set(target, { path: target, name, folder: kind === "folder" })
    }
    return [...found.values()]
  })

export const mentionsBlock = (root: string, files: ReadonlyArray<MentionedFile>): string =>
  [
    "<humanity-mentions>",
    "The human mentioned these, relative to your working folder:",
    ...files.map(
      (file) =>
        `- ${relative(root, file.path).split("\\").join("/") || "."}${file.folder ? "/" : ""}`,
    ),
    "</humanity-mentions>",
  ].join("\n")

export const withMentions = (
  cwd: string,
  message: AgentUserMessage,
): Effect.Effect<AgentUserMessage> =>
  Effect.gen(function* () {
    const files = yield* mentionedFiles(cwd, message.mentions ?? [])
    if (files.length === 0) return message
    const root = yield* Effect.promise(() => realpath(cwd).catch(() => cwd))
    return { ...message, text: `${message.text}\n\n${mentionsBlock(root, files)}` }
  })
