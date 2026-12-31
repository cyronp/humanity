import { useAtomSet } from "@effect/atom-react"
import {
  type BranchPublication,
  type FileDiff,
  type MergeMethod,
  type PullRequest,
  type PullRequestFeed,
  type Session,
  plural,
  forgeTerms,
  effectiveSettingsOf,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import {
  ArrowUpFromLine,
  ChevronDown,
  CircleCheck,
  Clock,
  GitMerge,
  GitPullRequest,
  Sparkles,
} from "lucide-react"
import { type ComponentProps, type ReactNode, useId, useRef, useState } from "react"
import { Hint, Hinted } from "@/components/Hint"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useProject } from "@/features/projects/atoms"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { isMac } from "@/lib/shortcuts"
import { IconButton } from "@/components/IconButton"
import {
  commitAtom,
  mergePullRequestAtom,
  mergeWhenReadyAtom,
  pushAtom,
  setPullRequestDraftAtom,
  useWritingEnabled,
  writeCommitMessageAtom,
} from "../atoms.ts"
import { useIsWide } from "@/lib/useIsWide"
import { isBusy } from "../state.ts"
import {
  commitPaths,
  mergeOptions,
  preferMergeMethod,
  type PrimaryAction as Action,
  summarizeChecks,
} from "./publication.ts"
import { withSecretsCheck } from "@/features/secrets/secretsPrompt"
import { EMPTY_COMMIT_DRAFT, useCommitDraft } from "../drafts.ts"
import { useCommitRequest } from "./commitRequest.ts"

export const WAIT_FOR_AGENT = "Available when the agent finishes."

export interface PanelError {
  readonly title: string
  readonly message: string
}

export function PrimaryAction({
  action,
  session,
  publication,
  feed,
  onError,
  onOpenPullRequest,
}: {
  readonly action: Action
  readonly session: Session
  readonly publication: BranchPublication
  readonly feed: PullRequestFeed | undefined
  readonly onError: (error: PanelError | undefined) => void
  readonly onOpenPullRequest: () => void
}) {
  const pullRequest = feed?.pullRequest ?? null
  switch (action.kind) {
    case "commit":
      return null
    case "push":
      return <PushAction session={session} onError={onError} />
    case "open-pull-request":
      return publication.forge === null || publication.branch === null ? null : (
        <Hinted hint={isBusy(session.status) ? WAIT_FOR_AGENT : null}>
          <Button size="sm" disabled={isBusy(session.status)} onClick={onOpenPullRequest}>
            <GitPullRequest />
            {publication.forge === "github" ? "Open PR" : "Open MR"}
          </Button>
        </Hinted>
      )
    case "ready":
      return pullRequest === null ? null : (
        <ReadyAction session={session} pullRequest={pullRequest} onError={onError} />
      )
    case "merge":
      return pullRequest === null || feed === undefined ? null : (
        <MergeAction session={session} pullRequest={pullRequest} feed={feed} />
      )
  }
}

export function WriteButton({
  label,
  tooltip,
  writing,
  disabled,
  onClick,
  className,
}: {
  readonly label: string
  readonly tooltip: string
  readonly writing: boolean
  readonly disabled: boolean
  readonly onClick: () => void
  readonly className?: string
}) {
  return (
    <IconButton
      variant="ghost"
      size="icon-xs"
      label={writing ? "Writing…" : label}
      tooltip={tooltip}
      disabled={writing || disabled}
      onClick={onClick}
      className={cn("text-muted-foreground hover:text-foreground", className)}
    >
      {writing ? <Spinner className="size-3.5" /> : <Sparkles />}
    </IconButton>
  )
}

function ActionPopover({
  icon,
  label,
  open,
  onOpenChange,
  hint,
  variant,
  children,
}: {
  readonly icon: ReactNode
  readonly label: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly hint: string | null
  readonly variant?: ComponentProps<typeof Button>["variant"]
  readonly children: ReactNode
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Hinted hint={hint}>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant={variant}
            disabled={hint !== null}
            className="h-8 gap-1.5 rounded-full px-3"
          >
            {icon}
            {label}
            <ChevronDown className="opacity-70" />
          </Button>
        </PopoverTrigger>
      </Hinted>
      <PopoverContent side="top" align="end" className="w-80 gap-3">
        {children}
      </PopoverContent>
    </Popover>
  )
}

interface Method<M extends string> {
  readonly method: M
  readonly label: string
  readonly description: string
}

function MethodList<M extends string>({
  label = "Select method",
  options,
  disabled,
  pending,
  onPick,
}: {
  readonly label?: string
  readonly options: ReadonlyArray<Method<M>>
  readonly disabled: boolean
  readonly pending: M | null
  readonly onPick: (method: M) => void
}) {
  return (
    <div className="flex flex-col gap-0.5" role="group" aria-label={label}>
      <p className="px-1.5 pb-0.5 text-2sm text-muted-foreground">{label}</p>
      {options.map((option) => (
        <button
          key={option.method}
          type="button"
          disabled={disabled || pending !== null}
          onClick={() => onPick(option.method)}
          className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-50"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span>{option.label}</span>
            <span className="text-2sm text-muted-foreground">{option.description}</span>
          </span>
          {pending === option.method && <Spinner className="size-3.5" />}
        </button>
      ))}
    </div>
  )
}

type CommitMethod = "commit" | "commit-push"

const COMMIT_ROOMY_WIDTH = 360

export function CommitBar({
  session,
  publication,
  files,
  checks,
  onCommitted,
  onPushFailed,
}: {
  readonly session: Session
  readonly publication: BranchPublication
  readonly files: ReadonlyArray<FileDiff>
  readonly checks?: ReactNode
  readonly onCommitted: () => void
  readonly onPushFailed: (error: PanelError) => void
}) {
  const commit = useAtomSet(commitAtom, { mode: "promiseExit" })
  const push = useAtomSet(pushAtom, { mode: "promiseExit" })
  const writeMessage = useAtomSet(writeCommitMessageAtom, { mode: "promiseExit" })
  const [writing, setWriting] = useState(false)
  const writes = useWritingEnabled()
  const [commitDraft, setCommitDraft] = useCommitDraft(session.id)
  const message = commitDraft.message
  const left = new Set(commitDraft.excludedPaths)
  const setMessage = (next: string) => setCommitDraft((current) => ({ ...current, message: next }))
  const [pending, setPending] = useState<CommitMethod | null>(null)
  const [error, setError] = useState<PanelError>()
  const field = useRef<HTMLTextAreaElement>(null)
  const [attachBox, roomy] = useIsWide(COMMIT_ROOMY_WIDTH)
  useCommitRequest(session.id, () => field.current?.focus())
  const busy = isBusy(session.status)
  const writeLabel = writing ? "Writing…" : message.trim() === "" ? "Write it" : "Rewrite"

  const picked = files.filter((file) => !left.has(file.filePath))
  const everything = picked.length === files.length
  const branch = publication.branch ?? session.branch
  const canPush =
    publication.branch !== null && (publication.forge !== null || publication.upstream !== null)
  const ready = message.trim() !== "" && picked.length > 0 && !busy

  const run = async (method: CommitMethod) => {
    if (!ready || pending !== null) return
    setPending(method)
    setError(undefined)
    const exit = await withSecretsCheck((allowSecrets) =>
      commit({
        payload: {
          sessionId: session.id,
          message: message.trim(),
          ...(everything ? {} : { paths: commitPaths(picked) }),
          ...(allowSecrets ? { allowSecrets } : {}),
        },
        reactivityKeys: [
          keys.sessionDiff(session.id),
          keys.sessionCommits(session.id),
          keys.git(session.projectId),
          keys.publication(session.id),
        ],
      }),
    )
    if (Exit.isFailure(exit)) {
      setPending(null)
      setError({ title: "The commit failed", message: describeCause(exit.cause) })
      return
    }
    setCommitDraft(EMPTY_COMMIT_DRAFT)
    if (method === "commit-push") {
      const pushed = await withSecretsCheck((allowSecrets) =>
        push({
          payload: { sessionId: session.id, ...(allowSecrets ? { allowSecrets } : {}) },
          reactivityKeys: [
            keys.publication(session.id),
            keys.sessionCommits(session.id),
            keys.git(session.projectId),
            keys.sync(session.id),
          ],
        }),
      )
      if (Exit.isFailure(pushed)) {
        setPending(null)
        onPushFailed({
          title: "Committed, but the push failed",
          message: describeCause(pushed.cause),
        })
        return
      }
    }
    setPending(null)
    if (everything) onCommitted()
  }

  const write = async () => {
    if (writing || picked.length === 0) return
    setWriting(true)
    setError(undefined)
    const exit = await writeMessage({
      payload: {
        sessionId: session.id,
        ...(everything ? {} : { paths: commitPaths(picked) }),
      },
    })
    setWriting(false)
    if (Exit.isFailure(exit)) {
      setError({ title: "The message was not written", message: describeCause(exit.cause) })
      return
    }
    setMessage(exit.value)
  }

  return (
    <div
      ref={attachBox}
      className="m-2.5 flex shrink-0 flex-col overflow-hidden rounded-2xl border border-border/65 bg-popover"
    >
      {checks}
      {error !== undefined && (
        <div className="p-3 pb-0">
          <ErrorNote title={error.title} message={error.message} />
        </div>
      )}
      <Textarea
        ref={field}
        data-commit-message
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            void run("commit")
          }
        }}
        placeholder="Commit message"
        aria-label="Commit message"
        rows={1}
        className="block max-h-34 min-h-10 resize-none rounded-none border-0 bg-transparent px-3.5 pt-3 pb-1.5 text-2sm shadow-none focus-visible:ring-0 md:text-2sm dark:bg-transparent"
      />
      <div
        className={cn(
          "flex flex-wrap items-center justify-end gap-1 p-1.5 pt-0 **:data-[slot=button]:h-8 **:data-[slot=button]:rounded-full",
          roomy ? "**:data-[slot=button]:px-3" : "**:data-[slot=button]:px-2.5",
        )}
      >
        {writes && (
          <Hint label={roomy ? undefined : writeLabel}>
            <Button
              variant="ghost"
              size="sm"
              disabled={writing || picked.length === 0}
              onClick={() => void write()}
              aria-label={writeLabel}
              className="mr-auto -ml-1 text-muted-foreground"
            >
              {writing ? <Spinner className="size-3.5" /> : <Sparkles />}
              {roomy && writeLabel}
            </Button>
          </Hint>
        )}
        <Hinted hint={busy ? WAIT_FOR_AGENT : null}>
          <div className={cn("flex items-center", roomy && "gap-1")}>
            {canPush && (
              <Hint label={`Commit, then push ${branch} to origin`}>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!ready || pending !== null}
                  onClick={() => void run("commit-push")}
                  className="text-muted-foreground"
                >
                  {pending === "commit-push" && <Spinner className="size-3.5" />}
                  Commit and push
                </Button>
              </Hint>
            )}
            <Hint label={`Commit to ${branch} (${isMac() ? "⌘" : "Ctrl"}+Enter)`}>
              <Button
                size="sm"
                disabled={!ready || pending !== null}
                onClick={() => void run("commit")}
              >
                {pending === "commit" && <Spinner className="size-3.5" />}
                {everything ? "Commit" : `Commit ${plural(picked.length, "file")}`}
              </Button>
            </Hint>
          </div>
        </Hinted>
      </div>
    </div>
  )
}

function PushAction({
  session,
  onError,
}: {
  readonly session: Session
  readonly onError: (error: PanelError | undefined) => void
}) {
  const push = useAtomSet(pushAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const busy = isBusy(session.status)

  const onPush = async () => {
    setPending(true)
    onError(undefined)
    const exit = await withSecretsCheck((allowSecrets) =>
      push({
        payload: { sessionId: session.id, ...(allowSecrets ? { allowSecrets } : {}) },
        reactivityKeys: [
          keys.publication(session.id),
          keys.sessionCommits(session.id),
          keys.git(session.projectId),
          keys.sync(session.id),
        ],
      }),
    )
    setPending(false)
    if (Exit.isFailure(exit))
      onError({ title: "The push failed", message: describeCause(exit.cause) })
  }

  return (
    <Hinted hint={busy ? WAIT_FOR_AGENT : null}>
      <Button size="sm" disabled={busy || pending} onClick={() => void onPush()}>
        {pending ? <Spinner className="size-3.5" /> : <ArrowUpFromLine />}
        {pending ? "Pushing…" : "Push"}
      </Button>
    </Hinted>
  )
}

function ReadyAction({
  session,
  pullRequest,
  onError,
}: {
  readonly session: Session
  readonly pullRequest: PullRequest
  readonly onError: (error: PanelError | undefined) => void
}) {
  const setDraft = useAtomSet(setPullRequestDraftAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const terms = forgeTerms(pullRequest.forge)

  const onReady = async () => {
    setPending(true)
    onError(undefined)
    const exit = await setDraft({ payload: { sessionId: session.id, draft: false } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      onError({
        title: `The ${terms.noun} is still a draft`,
        message: describeCause(exit.cause),
      })
    }
  }

  return (
    <Button size="sm" disabled={pending} onClick={() => void onReady()}>
      {pending ? <Spinner className="size-3.5" /> : <CircleCheck />}
      Ready for review
    </Button>
  )
}

const failureOf = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) ? describeCause(exit.cause) : undefined

function MergeAction({
  session,
  pullRequest,
  feed,
}: {
  readonly session: Session
  readonly pullRequest: PullRequest
  readonly feed: PullRequestFeed
}) {
  const merge = useAtomSet(mergePullRequestAtom, { mode: "promiseExit" })
  const mergeWhenReady = useAtomSet(mergeWhenReadyAtom, { mode: "promiseExit" })
  const project = useProject(session.projectId)
  const preferred = project === undefined ? null : effectiveSettingsOf(project).mergeMethod
  const [open, setOpen] = useState(false)
  const [comment, setComment] = useState("")
  const [pending, setPending] = useState<MergeMethod | "off" | null>(null)
  const [error, setError] = useState<PanelError>()
  const [chosenToWait, setChosenToWait] = useState<boolean>()
  const terms = forgeTerms(pullRequest.forge)
  const checks = summarizeChecks(feed.checks)
  const held = feed.mergeWhenReady
  const methods = preferMergeMethod(mergeOptions(pullRequest.forge), preferred)
  const waits =
    held === null &&
    (chosenToWait ?? (checks.overall === "failure" || checks.overall === "pending"))

  const run = async (method: MergeMethod | "off") => {
    if (pending !== null) return
    setPending(method)
    setError(undefined)
    const sessionId = session.id
    const asked = method === "off" ? null : { method, comment, headSha: pullRequest.headSha }
    const failure =
      asked === null || waits
        ? failureOf(await mergeWhenReady({ payload: { sessionId, merge: asked } }))
        : failureOf(
            await merge({
              payload: { sessionId, merge: asked },
              reactivityKeys: [
                keys.publication(sessionId),
                keys.git(session.projectId),
                keys.sync(sessionId),
              ],
            }),
          )
    setPending(null)
    if (failure !== undefined) {
      setError({
        title: asked === null || waits ? "Nothing was changed" : `The ${terms.noun} was not merged`,
        message: failure,
      })
      return
    }
    setComment("")
    setChosenToWait(undefined)
    setOpen(false)
  }

  return (
    <ActionPopover
      icon={held === null ? <GitMerge /> : <Clock />}
      label={held === null ? "Merge" : "Merges when ready"}
      variant={held === null ? "default" : "outline"}
      open={open}
      onOpenChange={setOpen}
      hint={null}
    >
      {held === null ? (
        <>
          <Textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            rows={3}
            placeholder="Leave a comment (optional)"
            aria-label="Comment"
            autoFocus
          />
          <WaitSwitch
            checked={waits}
            onChange={setChosenToWait}
            detail={
              checks.overall === "failure" ? (
                <span className="text-destructive">{plural(checks.failed, "check")} failing</span>
              ) : checks.overall === "pending" ? (
                `${plural(checks.pending, "check")} still running`
              ) : (
                "Waits for its checks and approvals"
              )
            }
          />
        </>
      ) : (
        <div className="flex items-start justify-between gap-3 px-1.5">
          <p className="flex min-w-0 flex-col">
            <span>
              {methods.find((each) => each.method === held.method)?.label ?? "Merge"} when ready
            </span>
            <span className="text-2sm text-muted-foreground">
              {held.waitingFor === null ? "" : `Waiting for ${held.waitingFor}. `}
              Keep Humanity open. New commits turn it off.
            </span>
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={pending !== null}
            onClick={() => void run("off")}
          >
            {pending === "off" && <Spinner className="size-3.5" />}
            Turn off
          </Button>
        </div>
      )}
      <MethodList
        label={held === null ? "Select method" : "Merge now instead"}
        options={methods}
        disabled={pending === "off"}
        pending={pending === "off" ? null : pending}
        onPick={(method) => void run(method)}
      />
      {error !== undefined && <ErrorNote title={error.title} message={error.message} />}
    </ActionPopover>
  )
}

function WaitSwitch({
  checked,
  onChange,
  detail,
}: {
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  readonly detail: ReactNode
}) {
  const labelId = useId()
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 px-1.5">
      <span className="flex min-w-0 flex-col">
        <span id={labelId}>Merge when ready</span>
        <span className="text-2sm text-muted-foreground">{detail}</span>
      </span>
      <Switch
        aria-labelledby={labelId}
        checked={checked}
        onCheckedChange={onChange}
        className="mt-0.5"
      />
    </label>
  )
}
