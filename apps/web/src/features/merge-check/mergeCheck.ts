import type { MergeCheck } from "@humanity/contracts"

export const conflictOf = (check: MergeCheck) =>
  check.steps.find(({ outcome }) => outcome === "conflict")

export const filesLeftOut = (check: MergeCheck): ReadonlyArray<string> => [
  ...check.targetUncommittedFiles,
  ...check.steps.flatMap(({ uncommittedFiles }) => uncommittedFiles),
]

export const reorderBranches = (
  branches: ReadonlyArray<string>,
  index: number,
  direction: "up" | "down",
): ReadonlyArray<string> => {
  const target = direction === "up" ? index - 1 : index + 1
  if (index < 0 || index >= branches.length || target < 0 || target >= branches.length) {
    return branches
  }
  const next = [...branches]
  const [moved] = next.splice(index, 1)
  if (moved !== undefined) next.splice(target, 0, moved)
  return next
}

export const conflictDraft = (check: MergeCheck): string => {
  const conflict = conflictOf(check)
  return [
    `Merging these branches into \`${check.targetBranch}\` (${check.targetCommit.slice(0, 8)}) one after the other conflicts:`,
    ...check.steps.map(
      ({ branch, commit }, index) => `${index + 1}. \`${branch}\` (${commit.slice(0, 8)})`,
    ),
    ...(conflict === undefined
      ? []
      : [
          "",
          `The conflict comes with \`${conflict.branch}\`:`,
          ...conflict.conflictingFiles.map((file) => `- \`${file}\``),
          ...(conflict.detail === null ? [] : [conflict.detail]),
        ]),
    "",
    "Work in a separate worktree and leave the branches as they are. Find why they conflict and propose the smallest fix.",
  ].join("\n")
}
