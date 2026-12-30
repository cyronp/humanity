import type {
  TranscriptApproval,
  ChatMessage,
  ProofOfWork,
  RequirementChange,
  Session,
  ToolCall,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Plus, X } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { IconButton } from "@/components/IconButton"
import { MessageAttachments } from "@/features/chat/attachments"
import { plansIn, planRequest, planState } from "@/features/plans/plans"
import { useAction } from "@/lib/useAction"
import { changeRequirementAtom } from "./atoms.ts"
import { useCheckSuites } from "./ChecksButton.tsx"
import { evidenceLabel, proofRows, reviewLabel } from "./proof.ts"

export interface ProofSources {
  readonly messages: ReadonlyArray<ChatMessage>
  readonly approvals: ReadonlyMap<string, TranscriptApproval>
  readonly calls: Readonly<Record<string, ToolCall>>
}

export function ProofChecklist({
  session,
  sources,
  proof,
  refresh,
}: {
  readonly session: Session
  readonly sources: ProofSources
  readonly proof: ProofOfWork
  readonly refresh: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState("")
  const [suite, setSuite] = useState("")
  const [imageId, setImageId] = useState("")
  const { run, pending, error } = useAction(changeRequirementAtom)
  const rows = proofRows(proof, useCheckSuites(session))
  const images = sources.messages.flatMap(({ content }) =>
    content._tag === "user"
      ? (content.attachments?.filter((item) => item.kind === "image") ?? [])
      : [],
  )
  const prompt = sources.messages.findLast(({ content }) => content._tag === "user")?.content
  const approved = adding
    ? plansIn(sources.messages).findLast(
        ({ plan, toolUseId }) =>
          planState(
            planRequest(toolUseId, plan, sources.approvals),
            sources.calls[toolUseId],
            false,
          ) === "accepted",
      )
    : undefined
  const change = async (action: RequirementChange) => {
    const exit = await run({ payload: { sessionId: session.id, change: action } })
    if (Exit.isFailure(exit)) return
    refresh()
    if (action._tag === "Add") {
      setText("")
      setSuite("")
      setImageId("")
      setAdding(false)
    }
  }
  const editable = session.status !== "ended"
  return (
    <div className="space-y-2 border-t pt-2">
      <div className="flex items-center justify-between">
        <span className="font-medium">Requirements</span>
        {editable && (
          <Button size="xs" variant="muted" onClick={() => setAdding(!adding)}>
            {adding ? (
              "Cancel"
            ) : (
              <>
                <Plus /> Add requirement
              </>
            )}
          </Button>
        )}
      </div>
      {!adding && !proof.requirements.length && (
        <p className="text-muted-foreground">
          Add a requirement to link a check or record your own review.
        </p>
      )}
      {adding && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!pending && text.trim())
              void change({
                _tag: "Add",
                text: text.trim(),
                suite: suite || null,
                imageId: imageId || null,
              })
          }}
        >
          <Input
            aria-label="Requirement"
            maxLength={500}
            value={text}
            placeholder="What should work?"
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {prompt?._tag === "user" && prompt.text && (
              <Button
                type="button"
                variant="muted"
                size="xs"
                onClick={() => setText(prompt.text.trim().slice(0, 500))}
              >
                Use last prompt
              </Button>
            )}
            {approved && (
              <select
                className="min-w-0 max-w-full rounded-lg border bg-background p-1"
                aria-label="Use an accepted plan item"
                value=""
                onChange={(event) => setText(event.target.value.slice(0, 500))}
              >
                <option value="">Use accepted plan…</option>
                {approved.plan.body
                  .split("\n")
                  .map((line) => line.trim().replace(/^[-*+] (?:\[[ xX]\] )?/, ""))
                  .filter(Boolean)
                  .map((line, index) => (
                    <option key={index} value={line}>
                      {line.slice(0, 90)}
                    </option>
                  ))}
              </select>
            )}
            {rows.length > 0 && (
              <select
                className="rounded-lg border bg-background p-1"
                aria-label="Linked check"
                value={suite}
                onChange={(event) => setSuite(event.target.value)}
              >
                <option value="">Link a check…</option>
                {rows.map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            {images.length > 0 && (
              <select
                className="max-w-full rounded-lg border bg-background p-1"
                aria-label="Linked image"
                value={imageId}
                onChange={(event) => setImageId(event.target.value)}
              >
                <option value="">Link a thread image…</option>
                {images.map((image) => (
                  <option key={image.id} value={image.id}>
                    {image.name}
                  </option>
                ))}
              </select>
            )}
            <Button className="ml-auto" type="submit" size="xs" disabled={pending || !text.trim()}>
              Save requirement
            </Button>
          </div>
        </form>
      )}
      {proof.requirements.map((item) => {
        const linked = rows.find((row) => row.name === item.suite)
        const image = images.find((each) => each.id === item.imageId)
        return (
          <div
            key={item.id}
            className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 p-2"
          >
            <div className="min-w-32 flex-1 space-y-1">
              <div className="wrap-anywhere">{item.text}</div>
              <div className="text-muted-foreground" title={item.reviewedAt ?? undefined}>
                {reviewLabel[item.review]}
                {item.suite &&
                  " · " +
                    item.suite +
                    " · " +
                    (linked ? evidenceLabel(linked.latest) : "Check removed")}
              </div>
              {image ? (
                <MessageAttachments sessionId={session.id} attachments={[image]} />
              ) : (
                item.imageId && <span>Image unavailable in loaded messages</span>
              )}
            </div>
            {editable && (
              <>
                <Button
                  size="xs"
                  variant="muted"
                  disabled={pending}
                  onClick={() =>
                    void change({
                      _tag: "Review",
                      id: item.id,
                      confirmed: item.review !== "confirmed",
                    })
                  }
                >
                  {item.review === "confirmed" ? "Undo review" : "Confirm manually"}
                </Button>
                <IconButton
                  size="icon-xs"
                  variant="ghost"
                  label="Remove requirement"
                  disabled={pending}
                  onClick={() => void change({ _tag: "Remove", id: item.id })}
                >
                  <X />
                </IconButton>
              </>
            )}
          </div>
        )
      })}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
