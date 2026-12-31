import { useAtomValue } from "@effect/atom-react"
import { countChanges } from "@humanity/diff"
import {
  type BranchComparison,
  type BranchPublication,
  type Forge,
  type Session,
  forgeTerms,
  effectiveSettingsOf,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChevronLeft, GitPullRequest } from "lucide-react"
import { useState } from "react"
import { Hinted } from "@/components/Hint"
import { AsyncView } from "@/components/AsyncView"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ChangeCount, FileDiffView } from "@/features/diff/FileDiffView"
import { branchesAtom } from "@/features/git/atoms"
import { useProject } from "@/features/projects/atoms"
import { useNow } from "@/lib/elapsed"
import { keys } from "@/lib/rpc"
import { PanelEmpty } from "@/components/PanelEmpty"
import { IconButton } from "@/components/IconButton"
import {
  comparisonAtom,
  comparisonKey,
  proofOfWorkAtom,
  createPullRequestAtom,
  useWritingEnabled,
  writeDescriptionAtom,
} from "../atoms.ts"
import { isBusy } from "../state.ts"
import { CommitRow } from "./CommitsTab.tsx"
import { fileKey } from "./DiffTab.tsx"
import { PaneFooter, PaneHeader, PaneWell } from "./Pane.tsx"
import { WAIT_FOR_AGENT, WriteButton } from "./PrimaryAction.tsx"
import { baseBranches } from "./publication.ts"
import { useAction } from "@/lib/useAction"
import { withSecretsCheck } from "@/features/secrets/secretsPrompt"
import { EMPTY_PULL_REQUEST_DRAFT, usePullRequestDraft } from "../drafts.ts"
import { useCheckSuites } from "../ChecksButton.tsx"
import { useTool } from "@/features/workflow/useWorkflow"
import { proofMarkdown } from "../proof.ts"

export function OpenPullRequestPage({
  session,
  publication,
  forge,
  branch,
  onBack,
  onOpened,
}: {
  readonly session: Session
  readonly publication: BranchPublication
  readonly forge: Forge
  readonly branch: string
  readonly onBack: () => void
  readonly onOpened: () => void
}) {
  const { run: create, error, pending } = useAction(createPullRequestAtom)
  const branches = useAtomValue(branchesAtom(session.projectId))
  const terms = forgeTerms(forge)
  const [prDraft, setPrDraft] = usePullRequestDraft(session.id)
  const base = prDraft.baseBranch ?? publication.defaultBranch
  const setBase = (baseBranch: string) => setPrDraft((current) => ({ ...current, baseBranch }))
  const comparison = useAtomValue(comparisonAtom(comparisonKey(session.id, base)))
  const title = prDraft.title
  const body = prDraft.body
  const setTitle = (next: string | null) => setPrDraft((current) => ({ ...current, title: next }))
  const setBody = (next: string) => setPrDraft((current) => ({ ...current, body: next }))
  const writeDescription = useAction(writeDescriptionAtom)
  const proves = useTool("proof")
  const proof = useAction(proofOfWorkAtom)
  const suites = useCheckSuites(session)
  const [summary, setSummary] = useState<string>()
  const previewProof = async () => {
    const exit = await proof.run({ payload: { sessionId: session.id } })
    if (Exit.isFailure(exit)) return
    setSummary(proofMarkdown(exit.value, suites))
  }
  const appendProof = () => {
    setPrDraft((current) => ({
      ...current,
      body: [current.body.trimEnd(), summary].filter(Boolean).join("\n\n"),
    }))
    setSummary(undefined)
  }
  const writes = useWritingEnabled()
  const write = async () => {
    const exit = await writeDescription.run({ payload: { sessionId: session.id, base } })
    if (Exit.isFailure(exit)) return
    setTitle(exit.value.title)
    setBody(exit.value.body)
  }
  const project = useProject(session.projectId)
  const draftByDefault =
    project === undefined ? false : effectiveSettingsOf(project).draftPullRequests
  const draft = prDraft.isDraft ?? draftByDefault
  const setDraft = (isDraft: boolean) => setPrDraft((current) => ({ ...current, isDraft }))
  const busy = isBusy(session.status)

  const known = AsyncResult.isSuccess(branches) ? branches.value : []
  const bases = baseBranches(known, branch, publication.defaultBranch)
  const suggested =
    known.find((each) => !each.isRemote && each.name === branch)?.subject ??
    (AsyncResult.isSuccess(comparison) ? comparison.value.commits[0]?.subject : undefined) ??
    ""
  const shownTitle = title ?? suggested
  const { noun } = forgeTerms(forge)

  const run = async () => {
    if (shownTitle.trim() === "" || pending || busy) return
    const exit = await withSecretsCheck((allowSecrets) =>
      create({
        payload: {
          sessionId: session.id,
          pullRequest: { title: shownTitle.trim(), body, base, draft },
          ...(allowSecrets ? { allowSecrets } : {}),
        },
        reactivityKeys: [
          keys.publication(session.id),
          keys.sessionCommits(session.id),
          keys.git(session.projectId),
          keys.sync(session.id),
        ],
      }),
    )
    if (Exit.isSuccess(exit)) {
      setPrDraft(EMPTY_PULL_REQUEST_DRAFT)
      onOpened()
    }
  }

  const cut = branch.lastIndexOf("/") + 1

  return (
    <>
      <PaneHeader className="pl-1">
        <IconButton variant="ghost" size="icon-sm" onClick={onBack} label="Back to Source control">
          <ChevronLeft />
        </IconButton>
        <h2 className="min-w-0 flex-1 truncate font-medium">Open a {noun}</h2>
      </PaneHeader>
      <PaneWell>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-4 p-4">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <GitPullRequest className="size-3.5 shrink-0" />
              <span>Into</span>
              <Select value={base} onValueChange={setBase}>
                <SelectTrigger
                  size="sm"
                  className="max-w-48 font-mono text-xs"
                  aria-label="Base branch"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {bases.map((name) => (
                    <SelectItem key={name} value={name} className="font-mono text-xs">
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span aria-hidden className="text-muted-foreground">
                ←
              </span>
              <code className="min-w-0 font-mono wrap-anywhere">
                <span className="text-muted-foreground">{branch.slice(0, cut)}</span>
                <span className="text-foreground">{branch.slice(cut)}</span>
              </code>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <Input
                  value={shownTitle}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Title"
                  aria-label="Title"
                  className={cn("h-9 text-md font-medium", writes && "pr-10")}
                  autoFocus
                />
                {writes && (
                  <WriteButton
                    label="Write the title and description"
                    tooltip="Write with AI"
                    writing={writeDescription.pending}
                    disabled={false}
                    onClick={() => void write()}
                    className="absolute top-1/2 right-1.5 -translate-y-1/2"
                  />
                )}
              </div>
              {writeDescription.error !== undefined && (
                <p className="text-2sm text-destructive">{writeDescription.error}</p>
              )}
            </div>
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={5}
              placeholder="Description (optional). Markdown works."
              aria-label="Description"
              className="min-h-28"
            />
            {summary !== undefined ? (
              <div className="space-y-2">
                <Textarea
                  aria-label="Proof of work summary"
                  rows={7}
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="xs"
                    disabled={!summary.trim() || writeDescription.pending}
                    onClick={appendProof}
                  >
                    Add to description
                  </Button>
                  <Button size="xs" variant="muted" onClick={() => setSummary(undefined)}>
                    Discard summary
                  </Button>
                </div>
              </div>
            ) : (
              proves && (
                <Button
                  className="self-start"
                  size="xs"
                  variant="muted"
                  disabled={pending || proof.pending || writeDescription.pending || busy}
                  onClick={() => void previewProof()}
                >
                  {proof.pending ? "Reading checks…" : "Preview proof of work"}
                </Button>
              )
            )}
            {proof.error && (
              <p role="alert" className="text-2sm text-destructive">
                {proof.error}
              </p>
            )}
            {error !== undefined && (
              <ErrorNote title={`The ${terms.noun} was not opened`} message={error} />
            )}
            <AsyncView result={comparison} errorTitle={`Could not compare ${branch} with ${base}`}>
              {(value) => (
                <Carries
                  comparison={value}
                  forge={publication.forge}
                  editorRoot={session.worktreePath}
                />
              )}
            </AsyncView>
          </div>
        </ScrollArea>
      </PaneWell>
      <PaneFooter>
        <label className="flex items-center gap-2 text-2sm">
          <Checkbox checked={draft} onCheckedChange={(next) => setDraft(next === true)} />
          Draft
        </label>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onBack}>
          Cancel
        </Button>
        <Hinted hint={busy ? WAIT_FOR_AGENT : null}>
          <Button
            size="sm"
            disabled={
              shownTitle.trim() === "" || pending || proof.pending || summary !== undefined || busy
            }
            onClick={() => void run()}
          >
            {pending ? <Spinner className="size-3.5" /> : <GitPullRequest />}
            {pending ? "Opening…" : draft ? "Open as draft" : `Open ${noun}`}
          </Button>
        </Hinted>
      </PaneFooter>
    </>
  )
}

function Carries({
  comparison,
  forge,
  editorRoot,
}: {
  readonly comparison: BranchComparison
  readonly forge: Forge | null
  readonly editorRoot: string
}) {
  const now = useNow(60_000)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const total = countChanges(comparison.files.flatMap((file) => file.hunks))
  if (comparison.commits.length === 0) {
    return (
      <PanelEmpty className="px-0">
        Nothing to carry: this branch has no commits that <code>{comparison.base}</code> lacks.
      </PanelEmpty>
    )
  }
  const toggle = (key: string, next: boolean) =>
    setOpen((current) => {
      const updated = new Set(current)
      if (next) updated.add(key)
      else updated.delete(key)
      return updated
    })
  return (
    <>
      <section className="flex flex-col gap-2" aria-label="Commits">
        <h3 className="flex items-baseline gap-2 text-sm font-medium">
          Commits
          <span className="text-xs font-normal text-muted-foreground">
            {comparison.commits.length}
            {comparison.more ? "+" : ""}
          </span>
        </h3>
        <ul className="-mx-2.5">
          {comparison.commits.map((commit) => (
            <CommitRow key={commit.hash} commit={commit} forge={forge} now={now} />
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2" aria-label="Files changed">
        <h3 className="flex items-baseline gap-2 text-sm font-medium">
          Files changed
          <span className="flex items-baseline gap-1.5 text-xs font-normal text-muted-foreground">
            {comparison.files.length}
            <ChangeCount {...total} />
          </span>
        </h3>
        <div className="-mx-4 border-t border-border/60">
          {comparison.files.map((file) => {
            const key = fileKey(file)
            return (
              <FileDiffView
                key={key}
                file={file}
                flat
                editorRoot={editorRoot}
                open={open.has(key)}
                onOpenChange={(next) => toggle(key, next)}
              />
            )
          })}
        </div>
      </section>
    </>
  )
}
