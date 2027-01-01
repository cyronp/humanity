import { useAtomSet } from "@effect/atom-react"
import { secretsInLine, type Session, type SessionId } from "@humanity/contracts"
import { Cause, Exit, Predicate } from "effect"
import { useState } from "react"
import { readFileAtom, refreshFilesAtom, writeFileAtom } from "@/features/files/atoms"
import { describeCause } from "@/lib/errors"
import { AGENTS_FILE, CLAUDE_FILE, ruleTargets, withRule } from "./rules.ts"

interface Opened {
  readonly content: string
  readonly bom: boolean
  /** Null for a file that isn't there. */
  readonly version: string | null
}
interface Refused {
  readonly error: string
}

const MISSING: Opened = { content: "", bom: false, version: null }

const contentOf = (file: Opened) => (file.version === null ? null : file.content)

/** Writes a rule in a thread's copy of the project's instruction files. */
export const useKeepRule = () => {
  const read = useAtomSet(readFileAtom, { mode: "promiseExit" })
  const write = useAtomSet(writeFileAtom, { mode: "promiseExit" })
  const refresh = useAtomSet(refreshFilesAtom)
  const [pending, setPending] = useState(false)

  const open = async (sessionId: SessionId, path: string): Promise<Opened | Refused> => {
    const exit = await read({ payload: { sessionId, path } })
    if (Exit.isSuccess(exit)) {
      return exit.value._tag === "Text" ? exit.value : { error: `${path} can't be edited here.` }
    }
    return Predicate.isTagged(Cause.squash(exit.cause), "FileNotFound")
      ? MISSING
      : { error: describeCause(exit.cause) }
  }

  const keepIn = async (
    { id: sessionId, provider }: Pick<Session, "id" | "provider">,
    rule: string,
  ): Promise<{ readonly files: ReadonlyArray<string> } | Refused> => {
    if (rule.split("\n").some((line) => secretsInLine(line).length > 0)) {
      return { error: "This looks like it has a secret in it, so it was not written." }
    }
    const agents = await open(sessionId, AGENTS_FILE)
    if ("error" in agents) return agents
    const claude = await open(sessionId, CLAUDE_FILE)
    if ("error" in claude) return claude
    const files = ruleTargets({ agents: contentOf(agents), claude: contentOf(claude) }, provider)
    for (const path of files) {
      // Read again, as one of the two can be a link to the other.
      const file = await open(sessionId, path)
      if ("error" in file) return file
      const content = withRule(file.content, rule)
      if (content === file.content) continue
      const exit = await write({
        payload: {
          sessionId,
          path,
          content,
          bom: file.bom,
          baseVersion: file.version,
          overwrite: false,
        },
      })
      if (Exit.isFailure(exit)) return { error: describeCause(exit.cause) }
    }
    return { files }
  }

  return {
    pending,
    keep: async (thread: Pick<Session, "id" | "provider">, rule: string) => {
      setPending(true)
      const kept = await keepIn(thread, rule)
      setPending(false)
      refresh(thread.id)
      return kept
    },
  }
}
