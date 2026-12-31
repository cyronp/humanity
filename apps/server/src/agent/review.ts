import {
  computeHunks,
  type Hunk,
  type Simulation,
  simulateEdit,
  simulateWrite,
} from "@humanity/diff"
import { isProtectedPath, PATCH_TOOL } from "@humanity/contracts"
import { Effect, Predicate } from "effect"
import { lstat, realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { isInsideDir } from "../paths.ts"

const SIMULATORS: Record<string, (original: string, input: Record<string, unknown>) => Simulation> =
  {
    Edit: (original, input) =>
      Predicate.isString(input["old_string"]) && Predicate.isString(input["new_string"])
        ? simulateEdit(original, {
            old_string: input["old_string"],
            new_string: input["new_string"],
            replace_all: input["replace_all"] === true,
          })
        : { ok: false, reason: "The Edit call is missing old_string or new_string." },
    Write: (_original, input) =>
      Predicate.isString(input["content"])
        ? simulateWrite({ content: input["content"] })
        : { ok: false, reason: "The Write call is missing its content." },
  }

export type ReviewTarget =
  | {
      readonly _tag: "Target"
      readonly absolutePath: string
      readonly filePath: string
    }
  | { readonly _tag: "Confirm" }
  | { readonly _tag: "Deny"; readonly message: string }

const patchDenial = (input: Record<string, unknown>): string | undefined => {
  const changes = input["changes"]
  if (!Array.isArray(changes) || changes.length === 0) return "The patch names no files."
  for (const change of changes as ReadonlyArray<unknown>) {
    const file = Predicate.isObject(change) ? (change as Record<string, unknown>) : {}
    const path = file["path"]
    if (!Predicate.isString(path) || path.trim() === "")
      return "The patch has a file without a path."
  }
  return undefined
}

export const reviewTarget = (
  toolName: string,
  input: Record<string, unknown>,
  worktree: string,
): ReviewTarget => {
  if (toolName === PATCH_TOOL) {
    const denial = patchDenial(input)
    return denial === undefined ? { _tag: "Confirm" } : { _tag: "Deny", message: denial }
  }
  if (SIMULATORS[toolName] === undefined) return { _tag: "Confirm" }
  const rawPath = input["file_path"]
  if (!Predicate.isString(rawPath) || rawPath.trim() === "") {
    return { _tag: "Deny", message: `The ${toolName} call has no file_path.` }
  }
  const absolutePath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(worktree, rawPath)
  if (!isInsideDir(worktree, absolutePath)) return { _tag: "Confirm" }
  return {
    _tag: "Target",
    absolutePath,
    filePath: relative(worktree, absolutePath).split(sep).join("/"),
  }
}

export type PlannedChange =
  | { readonly _tag: "Change"; readonly proposedContent: string; readonly hunks: Array<Hunk> }
  | { readonly _tag: "Deny"; readonly message: string }

export const planChange = (options: {
  readonly toolName: string
  readonly input: Record<string, unknown>
  readonly filePath: string
  readonly originalContent: string
  readonly idPrefix: string
}): PlannedChange => {
  const simulate = SIMULATORS[options.toolName]
  if (simulate === undefined) {
    return { _tag: "Deny", message: `${options.toolName} cannot be reviewed as a file change.` }
  }
  const simulation = simulate(options.originalContent, options.input)
  if (!simulation.ok) {
    return {
      _tag: "Deny",
      message: `NOT APPLIED: Humanity could not simulate this ${options.toolName} on ${options.filePath}: ${simulation.reason}`,
    }
  }
  const hunks = computeHunks(options.originalContent, simulation.content, {
    idPrefix: options.idPrefix,
  })
  if (hunks.length === 0) {
    return {
      _tag: "Deny",
      message: `NOT APPLIED: this ${options.toolName} would leave ${options.filePath} unchanged, so there is nothing to review.`,
    }
  }
  return { _tag: "Change", proposedContent: simulation.content, hunks }
}

export { isProtectedPath }

export const editedPaths = (
  toolName: string,
  input: Record<string, unknown>,
): ReadonlyArray<string> => {
  if (toolName === PATCH_TOOL) {
    const changes = input["changes"]
    if (!Array.isArray(changes)) return []
    return (changes as ReadonlyArray<unknown>).flatMap((change) => {
      const file = Predicate.isObject(change) ? (change as Record<string, unknown>) : {}
      return [file["path"], file["movePath"]].filter(
        (path): path is string => Predicate.isString(path) && path.trim() !== "",
      )
    })
  }
  return ["file_path", "notebook_path"].flatMap((key) => {
    const path = input[key]
    return Predicate.isString(path) && path.trim() !== "" ? [path] : []
  })
}

const isMissing = (cause: unknown) =>
  Predicate.isObject(cause) &&
  "code" in cause &&
  (cause.code === "ENOENT" || cause.code === "ENOTDIR")

const realPathOf = async (path: string): Promise<string | undefined> => {
  const rest: Array<string> = []
  let existing = path
  for (;;) {
    try {
      return join(await realpath(existing), ...rest)
    } catch (cause) {
      if (!isMissing(cause)) return undefined
      const dangling = await lstat(existing).then(
        () => true,
        () => false,
      )
      if (dangling) return undefined
      const parent = dirname(existing)
      if (parent === existing) return undefined
      rest.unshift(basename(existing))
      existing = parent
    }
  }
}

export interface EditPlacement {
  readonly denial: string | undefined
  readonly protectedPath: string | undefined
  readonly outsidePath: string | undefined
}

export const placeEdit = (
  toolName: string,
  input: Record<string, unknown>,
  worktree: string,
): Effect.Effect<EditPlacement> =>
  Effect.promise(async (): Promise<EditPlacement> => {
    const target = reviewTarget(toolName, input, worktree)
    if (target._tag === "Deny") {
      return { denial: target.message, protectedPath: undefined, outsidePath: undefined }
    }
    const root = await realpath(worktree).catch(() => undefined)
    let protectedPath: string | undefined
    let outsidePath: string | undefined
    for (const rawPath of editedPaths(toolName, input)) {
      const absolutePath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(worktree, rawPath)
      const real = root === undefined ? undefined : await realPathOf(absolutePath)
      if (root === undefined || real === undefined) {
        return {
          denial: `DENIED: Humanity could not tell where ${rawPath} leads, so nothing was changed.`,
          protectedPath: undefined,
          outsidePath: undefined,
        }
      }
      if (!isInsideDir(root, real)) outsidePath ??= real
      if (
        protectedPath === undefined &&
        (isProtectedPath(relative(worktree, absolutePath)) || isProtectedPath(relative(root, real)))
      ) {
        protectedPath = rawPath
      }
    }
    return { denial: undefined, protectedPath, outsidePath }
  })
