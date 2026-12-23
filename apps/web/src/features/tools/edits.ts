import { type Approval, PATCH_TOOL, type ProposedChange } from "@humanity/contracts"
import { computeHunks, countChanges } from "@humanity/diff"
import { stringField } from "./inputs.ts"
import { patchFiles } from "./patch.ts"

export const changeOf = (approval: Approval | undefined): ProposedChange | undefined =>
  approval?._tag === "change" ? approval.change : undefined

export interface Edit {
  readonly toolName: string
  readonly input: unknown
  readonly approval: Approval | undefined
}

export const snippetHunks = ({ toolName, input }: Edit) =>
  toolName === "Edit"
    ? computeHunks(stringField(input, "old_string") ?? "", stringField(input, "new_string") ?? "")
    : undefined

const hunksOf = (edit: Edit) =>
  edit.toolName === PATCH_TOOL
    ? patchFiles(edit.input).flatMap((file) => file.hunks)
    : (changeOf(edit.approval)?.hunks ?? snippetHunks(edit))

export const editTotals = (
  edits: ReadonlyArray<Edit>,
): { readonly added: number; readonly removed: number } | undefined => {
  let added = 0
  let removed = 0
  for (const edit of edits) {
    const hunks = hunksOf(edit)
    if (hunks === undefined) return undefined
    const counted = countChanges(hunks)
    added += counted.added
    removed += counted.removed
  }
  return edits.length === 0 ? undefined : { added, removed }
}
