import type { ForgeCall } from "@humanity/contracts"
import { Markdown } from "@/features/chat/Markdown"

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

const list = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : [])

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

const METHOD: Readonly<Record<string, string>> = {
  squash: "squash",
  merge: "merge commit",
  rebase: "rebase",
}

export const forgeBranches = (input: Readonly<Record<string, unknown>>): string | undefined => {
  const base = text(input["base"])
  if (base === "") return undefined
  const head = text(input["head"])
  const method = METHOD[text(input["method"])]
  return `${head === "" ? "into" : `${head} →`} ${base}${method === undefined ? "" : ` · ${method}`}`
}

function LineComments({ comments }: { readonly comments: ReadonlyArray<unknown> }) {
  return (
    <ul className="flex flex-col gap-2">
      {comments.map((each, index) => {
        const comment = record(each)
        return (
          <li key={index} className="flex flex-col gap-0.5">
            <span className="truncate font-mono text-xs text-muted-foreground">
              {text(comment["path"])}:{String(comment["line"])}
            </span>
            <Markdown text={text(comment["body"])} />
          </li>
        )
      })}
    </ul>
  )
}

export function ForgeRequest({
  call,
  input,
}: {
  readonly call: ForgeCall
  readonly input: Readonly<Record<string, unknown>>
}) {
  const renamed = call.tool === "pr_update" ? text(input["title"]) : ""
  const title = renamed === "" ? call.about : renamed
  const body = text(input["body"])
  const labels = list(input["labels"]).filter((label) => typeof label === "string")
  const comments = list(input["comments"])
  return (
    <div className="flex min-w-0 flex-col gap-2 px-4.5 py-3 text-sm">
      {title !== undefined && <p className="font-medium break-words">{title}</p>}
      {labels.length > 0 && <p className="text-xs text-muted-foreground">{labels.join(", ")}</p>}
      {body !== "" && <Markdown text={body} />}
      {comments.length > 0 && <LineComments comments={comments} />}
    </div>
  )
}
