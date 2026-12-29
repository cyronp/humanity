import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  AgentProvider,
  type ArenaReviewPreview,
  MAX_REVIEW_PROMPT,
  PROVIDER_NAMES,
  type Session,
  type SessionStatus,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { MessageCircleQuestion } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { Choice } from "@/components/Choice"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { Markdown } from "@/features/chat/Markdown"
import { DEFAULT_MODEL, shortModelName } from "@/features/providers/models"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { formatTokens } from "@/features/session/usage"
import { describeCause } from "@/lib/errors"
import { registry } from "@/lib/registry"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"

const reviewsAtom = Atom.family((groupId: string) =>
  HumanityClient.query(
    "ArenaReview.list",
    { groupId },
    { reactivityKeys: [keys.arenaReviews(groupId)] },
  ),
)
const previewAtom = HumanityClient.mutation("ArenaReview.preview")
const requestAtom = HumanityClient.mutation("ArenaReview.request")

const POLL_MS = 3_000

const WITHOUT_OPINION: Readonly<Partial<Record<SessionStatus, string>>> = {
  running: "Still reading…",
  waiting_for_human: "It asks you something in its thread.",
  error: "It stopped on an error.",
}

/** What a reviewer said, apart from what the checks found. */
export function ArenaReviews({
  groupId,
  project,
}: {
  readonly groupId: string
  readonly project: string
}) {
  const atom = reviewsAtom(groupId)
  const result = useAtomValue(atom)
  const navigate = useNavigate()
  const waiting =
    AsyncResult.isSuccess(result) &&
    result.value.some(
      (review) => review.status === "running" || review.status === "waiting_for_human",
    )
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => registry.refresh(atom), POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, atom])
  if (!AsyncResult.isSuccess(result) || result.value.length === 0) return null
  return (
    <section aria-label="Opinions" className="mx-1 mt-1 flex flex-col gap-2 rounded-xl border p-3">
      <h3 className="text-xs text-muted-foreground">
        An opinion from another agent. It does not change what the checks found.
      </h3>
      {result.value.map((review) => {
        const { sessionId } = review
        return (
          <details key={review.id} open={result.value.length === 1} className="text-2sm">
            <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {PROVIDER_NAMES[review.provider]}
              {review.model === null ? "" : ` · ${review.model}`}
              {review.outdated && <span className="text-warning"> · a run changed after this</span>}
            </summary>
            <div className="pt-2">
              {review.opinion === null ? (
                <p className="text-muted-foreground">
                  {review.sessionId === null
                    ? "Its thread was deleted before it answered."
                    : (WITHOUT_OPINION[review.status ?? "ended"] ?? "It ended without an answer.")}
                </p>
              ) : (
                <Markdown text={review.opinion} size="compact" />
              )}
              {sessionId !== null && (
                <Button
                  size="xs"
                  variant="muted"
                  className="mt-1"
                  onClick={() =>
                    void navigate({
                      to: "/projects/$projectId/sessions/$sessionId",
                      params: { projectId: project, sessionId },
                    })
                  }
                >
                  Open its thread
                </Button>
              )}
            </div>
          </details>
        )
      })}
    </section>
  )
}

interface Reviewer {
  readonly provider: AgentProvider
  readonly model: string | null
}

const keyOf = ({ provider, model }: Reviewer) => `${provider}|${model ?? ""}`

export function ArenaReviewPanel({
  groupId,
  session,
  onClose,
}: {
  readonly groupId: string
  readonly session: Session
  readonly onClose: () => void
}) {
  const id = useId()
  const load = useAtomSet(previewAtom, { mode: "promiseExit" })
  const request = useAction(requestAtom)
  const { models, connected } = useProviderModels()
  const [reviewer, setReviewer] = useState<Reviewer>({ provider: session.provider, model: null })
  const offered = AgentProvider.literals
    .filter((each) => connected[each])
    .flatMap((provider) => [
      { provider, model: null, label: `${PROVIDER_NAMES[provider]} · its default` },
      ...models[provider]
        .filter((model) => model.value !== DEFAULT_MODEL)
        .map((model) => ({
          provider,
          model: model.value,
          label: `${PROVIDER_NAMES[provider]} · ${shortModelName(model)}`,
        })),
    ])
  const [preview, setPreview] = useState<ArenaReviewPreview>()
  const [prompt, setPrompt] = useState<string>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    void load({ payload: { groupId, ...reviewer } }).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
      setError(undefined)
      setPreview(exit.value)
    })
    return () => {
      current = false
    }
  }, [load, groupId, reviewer])

  const text = prompt ?? preview?.prompt ?? ""
  const send = async () => {
    const exit = await request.run({
      payload: { groupId, ...reviewer, prompt: text },
      reactivityKeys: [keys.arenaReviews(groupId), keys.sessions(session.projectId)],
    })
    if (Exit.isSuccess(exit)) onClose()
  }
  return (
    <section
      aria-label="Ask another agent"
      className="mx-1 mt-1 flex flex-col gap-3 rounded-xl border bg-background/80 p-3 text-2sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Who should compare them?</span>
        <Choice
          label="Reviewer"
          className="max-w-full"
          value={keyOf(reviewer)}
          options={offered.map((each) => ({ value: keyOf(each), label: each.label }))}
          onChange={(key) => {
            const next = offered.find((each) => keyOf(each) === key)
            if (next === undefined) return
            setPreview(undefined)
            setReviewer({ provider: next.provider, model: next.model })
          }}
        />
      </div>
      {preview === undefined ? (
        error === undefined && <Spinner />
      ) : (
        <>
          <p className="text-muted-foreground">
            {preview.accountName} gets this text and nothing else, about{" "}
            {formatTokens(Math.ceil(text.length / 4))} tokens. The runs are not named, so their
            makers don&apos;t sway it.
          </p>
          <label htmlFor={`${id}-prompt`} className="sr-only">
            What it gets
          </label>
          <Textarea
            id={`${id}-prompt`}
            rows={10}
            maxLength={MAX_REVIEW_PROMPT}
            className="max-h-80 font-mono text-xs"
            value={text}
            onChange={(event) => setPrompt(event.target.value)}
          />
          {preview.omitted.length > 0 && (
            <p className="text-xs text-warning">Left out: {preview.omitted.join(", ")}.</p>
          )}
        </>
      )}
      {(error ?? request.error) !== undefined && (
        <InlineError>{error ?? request.error}</InlineError>
      )}
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="muted" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={request.pending || preview === undefined || text.trim() === ""}
          onClick={() => void send()}
        >
          {request.pending ? <Spinner /> : <MessageCircleQuestion />}
          Ask {PROVIDER_NAMES[reviewer.provider]}
        </Button>
      </div>
    </section>
  )
}
