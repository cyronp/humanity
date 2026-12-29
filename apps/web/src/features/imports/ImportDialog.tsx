import { useAtomValue } from "@effect/atom-react"
import {
  type ImportCandidate,
  type ImportPreview,
  isNoProject,
  plural,
  type Project,
  PROVIDER_NAMES,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { projectsAtom } from "@/features/projects/atoms"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { dialogState } from "@/lib/dialogState"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { matchesCandidate, resumeLabel } from "./imports.ts"

export const importDialog = dialogState<{ readonly projectId?: string | undefined }>()

const listAtom = Atom.family((projectId: Project["id"]) =>
  HumanityClient.query(
    "Imports.list",
    { projectId },
    { reactivityKeys: [keys.imports(projectId)] },
  ),
)
const previewAtom = HumanityClient.mutation("Imports.preview")
const runAtom = HumanityClient.mutation("Imports.run")

const COMMANDS: ReadonlyArray<PaletteCommand> = [
  {
    id: "imports.open",
    title: "Continue a conversation from the terminal",
    group: "New",
    keywords: ["import", "claude", "codex", "cli", "resume", "session"],
    run: () => importDialog.show({}),
  },
]

export function ImportDialog() {
  usePaletteCommands("imports", COMMANDS)
  return (
    <FeatureDialog
      state={importDialog}
      title="Continue a conversation from the terminal"
      description="Conversations Claude Code and Codex kept for this project's folder. Kiro and Antigravity don't let Humanity list theirs."
      className="sm:max-w-2xl"
    >
      {(value, close) => <Picker initial={value.projectId} close={close} />}
    </FeatureDialog>
  )
}

function Picker({
  initial,
  close,
}: {
  readonly initial: string | undefined
  readonly close: () => void
}) {
  const result = useAtomValue(projectsAtom)
  const [chosen, setChosen] = useState(initial)
  const projects = (AsyncResult.isSuccess(result) ? result.value : []).filter(
    (project) => !isNoProject(project.id),
  )
  const project = projects.find((each) => each.id === chosen) ?? projects[0]
  if (project === undefined) {
    return (
      <p className="well px-3.5 py-6 text-center text-2sm text-muted-foreground smooth-16">
        Add the project the conversation was about first.
      </p>
    )
  }
  return (
    <>
      <div className="px-1.5 pb-2">
        <Choice
          label="Project"
          value={project.id as string}
          options={projects.map((each) => ({ value: each.id as string, label: each.name }))}
          onChange={setChosen}
        />
      </div>
      <Conversations key={project.id} project={project} close={close} />
    </>
  )
}

function Conversations({
  project,
  close,
}: {
  readonly project: Project
  readonly close: () => void
}) {
  const result = useAtomValue(listAtom(project.id))
  const [query, setQuery] = useState("")
  const [preview, setPreview] = useState<ImportPreview>()
  const [reading, setReading] = useState<string>()
  const read = useAction(previewAtom)
  const run = useAction(runAtom)
  const navigate = useNavigate()

  const open = (sessionId: string) => {
    close()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: project.id, sessionId },
    })
  }
  const pick = async (candidate: ImportCandidate) => {
    setReading(candidate.id)
    const exit = await read.run({
      payload: { projectId: project.id, candidateId: candidate.id },
    })
    setReading(undefined)
    if (Exit.isSuccess(exit)) setPreview(exit.value)
  }
  const bring = async (candidate: ImportCandidate) => {
    const exit = await run.run({
      payload: { projectId: project.id, candidateId: candidate.id },
      reactivityKeys: [keys.sessions(project.id), keys.imports(project.id)],
    })
    if (Exit.isSuccess(exit)) open(exit.value.id)
  }

  if (preview !== undefined) {
    const { candidate } = preview
    return (
      <>
        <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
          <h3 className="text-sm font-medium wrap-anywhere">{candidate.title}</h3>
          <p className="text-2sm text-muted-foreground">
            {preview.messages} messages, {preview.toolCalls} tool calls.
            {preview.skipped > 0 &&
              ` ${plural(preview.skipped, "line")} could not be read, and ${preview.skipped === 1 ? "stays" : "stay"} out.`}
          </p>
          <p className="py-2 text-2sm">
            {candidate.resume === "native"
              ? "The next message goes on in the same conversation. Humanity has no snapshots of the work before now, so that part can be read and not restored."
              : `${candidate.resumeNote ?? "It can't go on in the same conversation."} A new conversation starts instead, with this one as a record.`}
          </p>
          {candidate.resume === "handoff" && (
            <details className="pb-2 text-2sm">
              <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                What the new conversation gets
              </summary>
              <pre className="pt-1.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                {preview.handoff}
              </pre>
            </details>
          )}
          <ol className="flex flex-col gap-2 border-t pt-2">
            {preview.entries.map((entry, index) => (
              <li key={index} className="line-clamp-4 text-2sm wrap-anywhere">
                {entry.text}
              </li>
            ))}
          </ol>
        </ScrollArea>
        {run.error !== undefined && <InlineError className="px-3 pt-2">{run.error}</InlineError>}
        <DialogFooter>
          <Button variant="muted" onClick={() => setPreview(undefined)}>
            Back
          </Button>
          <Button disabled={run.pending} onClick={() => void bring(candidate)}>
            {run.pending && <Spinner />}
            Import as a thread
          </Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <AsyncView result={result} errorTitle="Could not list the conversations">
      {({ candidates, problems }) => {
        const shown = candidates.filter((candidate) => matchesCandidate(candidate, query))
        return (
          <>
            {candidates.length > 6 && (
              <div className="px-1.5 pb-2">
                <Input
                  type="search"
                  aria-label="Search the conversations"
                  placeholder="Search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            )}
            <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-1.5">
              {shown.length === 0 ? (
                <p className="py-6 text-center text-2sm text-muted-foreground">
                  {candidates.length === 0
                    ? "No conversations were held in this project's folder."
                    : "Nothing matches."}
                </p>
              ) : (
                <ul>
                  {shown.map((candidate) => (
                    <li key={candidate.id}>
                      <button
                        type="button"
                        disabled={reading !== undefined}
                        onClick={() =>
                          candidate.imported === null
                            ? void pick(candidate)
                            : open(candidate.imported)
                        }
                        className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ProviderIcon
                          provider={candidate.provider}
                          className="mt-0.5 size-4 shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{candidate.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {PROVIDER_NAMES[candidate.provider]} · {candidate.accountName} ·{" "}
                            {new Date(candidate.updatedAt).toLocaleString()}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 text-xs",
                            candidate.resume === "native"
                              ? "text-success"
                              : "text-muted-foreground",
                          )}
                        >
                          {reading === candidate.id ? <Spinner /> : resumeLabel(candidate)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </ScrollArea>
            {problems.map((problem) => (
              <p key={problem} className="px-3 pt-2 text-xs text-warning">
                {problem}
              </p>
            ))}
            {read.error !== undefined && (
              <InlineError className="px-3 pt-2">{read.error}</InlineError>
            )}
          </>
        )
      }}
    </AsyncView>
  )
}
