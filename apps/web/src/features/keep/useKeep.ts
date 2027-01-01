import { Exit } from "effect"
import { useState } from "react"
import { saveBookmarkAtom } from "@/features/library/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import type { KeepRequest, WrittenRule } from "./atoms.ts"
import { KEEP_LIMITS, type KeepKind, ruleFrom, titleFrom } from "./keeping.ts"
import { useKeepRule } from "./useKeepRule.ts"

export interface KeepOptions {
  readonly request: KeepRequest
  readonly kinds: ReadonlyArray<KeepKind>
  /** The note of a bookmark that exists. */
  readonly note?: string | undefined
  readonly onDone: (written?: WrittenRule) => void
}

const NOTHING_WRITTEN: Readonly<Record<KeepKind, string>> = {
  rule: "Write what the agents should follow.",
  bookmark: "Give it a title.",
}

/** What the human writes in a keep card, and the calls that save it. */
export const useKeep = ({ request, kinds, note: saved = "", onDone }: KeepOptions) => {
  const [kind, setKind] = useState<KeepKind>(request.kind ?? kinds[0] ?? "rule")
  const [edited, setEdited] = useState<string>()
  const [note, setNote] = useState(saved)
  const [problem, setProblem] = useState<string>()
  const rules = useKeepRule()
  const mark = useAction(saveBookmarkAtom)

  const starts: Readonly<Record<KeepKind, string>> = {
    rule: ruleFrom(request.text),
    bookmark: request.bookmark?.title ?? titleFrom(request.text),
  }
  const text = (edited ?? starts[kind]).slice(0, KEEP_LIMITS[kind])

  const keep = async () => {
    const words = text.trim()
    if (words === "") return setProblem(NOTHING_WRITTEN[kind])
    setProblem(undefined)
    if (kind === "rule") {
      if (request.rule === undefined) return
      const kept = await rules.keep(request.rule, words)
      if ("error" in kept) return setProblem(kept.error)
      return onDone({ rule: words, files: kept.files })
    }
    if (request.bookmark === undefined) return
    const exit = await mark.run({
      payload: { bookmark: { ...request.bookmark, title: words, note } },
      reactivityKeys: [keys.bookmarks],
    })
    if (Exit.isSuccess(exit)) onDone()
  }

  return {
    kind,
    setKind,
    text,
    setText: (next: string) => {
      setEdited(next)
      setProblem(undefined)
    },
    note,
    setNote,
    keep,
    pending: rules.pending || mark.pending,
    error: problem ?? mark.error,
  }
}
