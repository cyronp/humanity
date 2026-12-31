import { PATCH_TOOL } from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { Pencil } from "lucide-react"
import { useMemo } from "react"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { HunkLines } from "@/features/diff/HunkView"
import { shortPath } from "../inputs.ts"
import { type PatchedFile, patchFiles } from "../patch.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { Line, OutputText, Path } from "./common.tsx"

const WORDS: Record<PatchedFile["kind"], Parameters<typeof said>[1]> = {
  add: { doing: "Creating", done: "Created", asked: "Create" },
  delete: { doing: "Deleting", done: "Deleted", asked: "Delete" },
  update: { doing: "Editing", done: "Edited", asked: "Edit" },
}

const usePatch = (props: ToolCallProps) => useMemo(() => patchFiles(props.input), [props.input])

export const patchRenderer: ToolRenderer = {
  name: "ApplyPatch",
  match: (toolName) => toolName === PATCH_TOOL,
  Icon: () => <Pencil />,
  Summary: (props) => {
    const files = usePatch(props)
    const first = files[0]
    const counts = countChanges(files.flatMap((file) => file.hunks))
    return (
      <Line
        verb={said(props.state, WORDS[files.length === 1 ? (first?.kind ?? "update") : "update"])}
      >
        <Path path={first === undefined ? "" : shortPath(first.path, props.worktreePath)} />
        {files.length > 1 && (
          <span className="shrink-0 text-muted-foreground">+{files.length - 1} more</span>
        )}
        <ChangeCount {...counts} />
      </Line>
    )
  },
  Detail: (props) => {
    const files = usePatch(props)
    const output = props.call?.output
    return (
      <div className="flex flex-col gap-3">
        {files.length === 0 && <p className="text-muted-foreground">The patch names no files.</p>}
        {files.map((file) => {
          const path = shortPath(file.path, props.worktreePath)
          return (
            <div key={file.path} className="flex flex-col gap-2">
              {(files.length > 1 || file.movePath !== undefined) && (
                <div className="flex min-w-0 items-baseline gap-1.5 text-muted-foreground">
                  <span className="shrink-0">{said(props.state, WORDS[file.kind])}</span>
                  <Path path={path} />
                  {file.movePath !== undefined && (
                    <>
                      <span className="shrink-0">and moved to</span>
                      <Path path={shortPath(file.movePath, props.worktreePath)} />
                    </>
                  )}
                  <ChangeCount {...countChanges(file.hunks)} />
                </div>
              )}
              {file.hunks.map((hunk) => (
                <HunkLines key={hunk.index} hunk={hunk} filePath={path} />
              ))}
            </div>
          )
        })}
        {output?.isError === true && <OutputText text={output.content} error />}
      </div>
    )
  },
}
