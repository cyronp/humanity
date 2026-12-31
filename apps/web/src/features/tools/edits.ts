import {
  type TranscriptApproval,
  PATCH_TOOL,
  type ChangeSummary,
  type ProposedChange,
} from "@humanity/contracts"
import { computeHunks, countChanges } from "@humanity/diff"
import { stringField } from "./inputs.ts"
import { patchFiles } from "./patch.ts"

export const changeOf = (
  approval: TranscriptApproval | undefined,
): ProposedChange | ChangeSummary | undefined =>
  approval?._tag === "change" ? approval.change : undefined

export interface Edit {
  readonly toolName: string
  readonly input: unknown
  readonly approval: TranscriptApproval | undefined
}

const wholeLines = (text: string) => (text === "" || text.endsWith("\n") ? text : `${text}\n`)

export const snippetHunks = ({ toolName, input }: Edit) => {
  if (toolName !== "Edit") return undefined
  const before = stringField(input, "old_string") ?? ""
  const after = stringField(input, "new_string") ?? ""
  return before !== after && wholeLines(before) === wholeLines(after)
    ? computeHunks(`${before}\n`, `${after}\n`)
    : computeHunks(wholeLines(before), wholeLines(after))
}

export const editCounts = (edit: Edit) => {
  const change = changeOf(edit.approval)
  if (change && "added" in change) return { added: change.added, removed: change.removed }
  const hunks =
    edit.toolName === PATCH_TOOL
      ? patchFiles(edit.input).flatMap((file) => file.hunks)
      : (change?.hunks ?? snippetHunks(edit))
  return hunks === undefined ? undefined : countChanges(hunks)
}

export const editTotals = (
  edits: ReadonlyArray<Edit>,
): { readonly added: number; readonly removed: number } | undefined => {
  let added = 0
  let removed = 0
  for (const edit of edits) {
    const counted = editCounts(edit)
    if (counted === undefined) return undefined
    added += counted.added
    removed += counted.removed
  }
  return edits.length === 0 ? undefined : { added, removed }
}
