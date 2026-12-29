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
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { projectsAtom } from "@/features/projects/atoms"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { GuestHeader, PaneFooter, PaneWell } from "@/features/session/panel/Pane"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { matchesCandidate, resumeLabel } from "./imports.ts"

const listAtom = Atom.family((projectId: Project["id"]) =>
  HumanityClient.query(
    "Imports.list",
    { projectId },
    { reactivityKeys: [keys.imports(projectId)] },
  ),
)
const previewAtom = HumanityClient.mutation("Imports.preview")
const runAtom = HumanityClient.mutation("Imports.run")

/** Conversations Claude Code and Codex kept for a project, to go on with as threads. */
function ImportPanel({
  initial,
  onClose: close,
}: {
  readonly initial: string | undefined
  readonly onClose: () => void
}) {
  const result = useAtomValue(projectsAtom)
  const [chosen, setChosen] = useState(initial)
  const projects = (AsyncResult.isSuccess(result) ? result.value : []).filter(
    (project) => !isNoProject(project.id),
  )
  const project = projects.find((each) => each.id === chosen) ?? projects[0]
  return (
    <>
      <GuestHeader name="Continue from the terminal" onClose={close}>
        <span className="pl-1.5 font-medium">Continue from the terminal</span>
        {projects.length > 1 && project !== undefined && (
          <Choice
            label="Project"
            className="max-w-44"
            value={project.id as string}
            options={projects.map((each) => ({ value: each.id as string, label: each.name }))}
            onChange={setChosen}
          />
        )}
      </GuestHeader>
      <PaneWell>
        {project === undefined ? (
          <p className="px-3.5 py-6 text-center text-2sm text-muted-foreground">
            Add the project the conversation was about first.
          </p>
        ) : (
          <Conversations key={project.id} project={project} close={close} />
        )}
      </PaneWell>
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
        <ScrollArea className="min-h-0 flex-1" viewportClassName="p-3.5">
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
        {run.error !== undefined && <InlineError className="px-3.5 py-2">{run.error}</InlineError>}
        <PaneFooter className="justify-end">
          <Button variant="muted" onClick={() => setPreview(undefined)}>
            Back
          </Button>
          <Button disabled={run.pending} onClick={() => void bring(candidate)}>
            {run.pending && <Spinner />}
            Import as a thread
          </Button>
        </PaneFooter>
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
              <div className="border-b border-(--frame) p-1.5">
                <Input
                  type="search"
                  aria-label="Search the conversations"
                  placeholder="Search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            )}
            <ScrollArea className="min-h-0 flex-1" viewportClassName="p-1.5">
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
              <p key={problem} className="px-3.5 py-2 text-xs text-warning">
                {problem}
              </p>
            ))}
            {read.error !== undefined && (
              <InlineError className="px-3.5 py-2">{read.error}</InlineError>
            )}
            <p className="border-t border-(--frame) px-3.5 py-2 text-xs text-muted-foreground">
              From Claude Code and Codex. Kiro and Antigravity don&apos;t let Humanity list theirs.
            </p>
          </>
        )
      }}
    </AsyncView>
  )
}

export default ImportPanel
