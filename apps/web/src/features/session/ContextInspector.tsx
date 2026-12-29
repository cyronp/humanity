import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type ChatMessage,
  formatBytes,
  type HandoffPreview,
  mentionedPaths,
  PROVIDER_NAMES,
  type Session,
  type SessionUsage,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { X } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { IconButton } from "@/components/IconButton"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { composerTarget } from "@/features/chat/composerBus"
import { HandoffDialog } from "@/features/chat/HandoffDialog"
import {
  excludeMemoryAtom,
  memoryDeliveriesAtom,
  memorySelectionAtom,
} from "@/features/memory/atoms"
import { MemoryPicker } from "@/features/memory/MemoryPicker"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { useTool } from "@/features/workflow/useWorkflow"
import { handoffPreviewAtom } from "./atoms.ts"
import { contextInspector, sentAttachments, textTokens } from "./contextParts.ts"
import { useComposerDraft } from "./drafts.ts"
import { formatTokens } from "./usage.ts"

export function ContextInspector({
  session,
  messages,
  usage,
  hasEarlier,
}: {
  readonly session: Session
  readonly messages: ReadonlyArray<ChatMessage>
  readonly usage: SessionUsage
  readonly hasEarlier: boolean
}) {
  const open = contextInspector.use()?.sessionId === session.id
  return (
    <Dialog open={open} onOpenChange={(next) => !next && contextInspector.close()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>What the agent reads</DialogTitle>
          <DialogDescription>
            What Humanity knows of the context. Sizes marked with ~ are estimates.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="px-3.5 py-3">
            <div className="flex flex-col gap-6">
              <NextMessage session={session} />
              <SentBefore session={session} messages={messages} hasEarlier={hasEarlier} />
              <Reported session={session} usage={usage} />
            </div>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  )
}

function Part({
  name,
  size,
  children,
}: {
  readonly name: string
  readonly size?: string | undefined
  readonly children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1 text-2sm">
      <p className="flex justify-between gap-3">
        <span className="min-w-0 truncate">{name}</span>
        {size !== undefined && (
          <span className="shrink-0 text-muted-foreground tabular-nums">{size}</span>
        )}
      </p>
      {children}
    </div>
  )
}

const estimate = (text: string) => `~${formatTokens(textTokens(text))} tokens`

function NextMessage({ session }: { readonly session: Session }) {
  const draft = useComposerDraft(session.id)
  const load = useAtomSet(handoffPreviewAtom, { mode: "promiseExit" })
  const [handoff, setHandoff] = useState<HandoffPreview | null>()
  const [trimming, setTrimming] = useState(false)
  const remembers = useTool("memory")
  const exclude = useAction(excludeMemoryAtom)
  const selection = useAtomValue(
    memorySelectionAtom(
      JSON.stringify({
        projectId: session.projectId,
        provider: session.provider,
        sessionId: session.id,
      }),
    ),
  )
  const deliveries = useAtomValue(memoryDeliveriesAtom(session.id))
  const delivered = AsyncResult.isSuccess(deliveries) && deliveries.value.length > 0
  const fresh = session.sdkSessionId === null || !delivered

  useEffect(() => {
    if (trimming) return
    let current = true
    void load({ payload: { sessionId: session.id } }).then((exit) => {
      if (current) setHandoff(Exit.isSuccess(exit) ? exit.value : undefined)
    })
    return () => {
      current = false
    }
  }, [load, session.id, session.sdkSessionId, session.provider, trimming])

  const mentioned = mentionedPaths(draft.text, draft.chosen)
  const empty =
    draft.text.trim() === "" && draft.blocks.length === 0 && draft.attachments.length === 0
  return (
    <Section title="With your next message">
      {empty && <p className="text-2sm text-muted-foreground">Your draft is empty.</p>}
      {draft.text.trim() !== "" && <Part name="Your message" size={estimate(draft.text)} />}
      {draft.blocks.map((block) => (
        <Part key={block.id} name="Folded text" size={estimate(block.text)} />
      ))}
      {mentioned.map((path) => (
        <Part key={path} name={path} size="read when sent" />
      ))}
      {draft.attachments.map((file) => (
        <div key={file.id} className="flex items-center gap-2 text-2sm">
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {formatBytes(file.size)}
          </span>
          <IconButton
            variant="ghost"
            size="icon-xs"
            label={`Remove ${file.name}`}
            onClick={() => composerTarget(session.id)?.dropAttachment(file.id)}
          >
            <X />
          </IconButton>
        </div>
      ))}
      {handoff != null && (
        <Part
          name={`This conversation, handed to ${PROVIDER_NAMES[session.provider]}`}
          size={`~${formatTokens(handoff.tokens)} tokens`}
        >
          <Button
            size="xs"
            variant="outline"
            className="self-start"
            onClick={() => setTrimming(true)}
          >
            Review its {handoff.entries.length} entries
          </Button>
        </Part>
      )}
      <HandoffDialog
        sessionId={session.id}
        target={PROVIDER_NAMES[session.provider]}
        open={trimming}
        onClose={() => setTrimming(false)}
      />
      {remembers && (
        <AsyncView result={selection} errorTitle="Could not read the project memory">
          {(value) =>
            value.entries.length === 0 ? null : (
              <Part name="Project memory">
                <p className="text-xs text-muted-foreground">
                  {fresh
                    ? "Goes along. Untick what this thread should not get."
                    : "The agent has these already. A change here goes with your next message."}
                </p>
                <MemoryPicker
                  selection={value}
                  disabled={exclude.pending}
                  onToggle={(memoryId, excluded) =>
                    void exclude.run({
                      payload: { sessionId: session.id, memoryId, excluded },
                      reactivityKeys: [keys.memory],
                    })
                  }
                />
                {exclude.error !== undefined && (
                  <p role="alert" className="text-destructive">
                    {exclude.error}
                  </p>
                )}
              </Part>
            )
          }
        </AsyncView>
      )}
    </Section>
  )
}

function SentBefore({
  session,
  messages,
  hasEarlier,
}: {
  readonly session: Session
  readonly messages: ReadonlyArray<ChatMessage>
  readonly hasEarlier: boolean
}) {
  const deliveries = useAtomValue(memoryDeliveriesAtom(session.id))
  const files = sentAttachments(messages)
  const memories = AsyncResult.isSuccess(deliveries) ? deliveries.value : []
  const prompts = messages.filter((message) => message.content._tag === "user")
  const words = prompts
    .map((message) => (message.content._tag === "user" ? message.content.text : ""))
    .join("\n")
  return (
    <Section title="Sent before">
      <Part
        name={prompts.length === 1 ? "1 message of yours" : `${prompts.length} messages of yours`}
        size={estimate(words)}
      />
      {files.map((file) => (
        <Part key={file.id} name={file.name} size={formatBytes(file.size)} />
      ))}
      {memories.map((delivery) => (
        <details key={delivery.createdAt} className="text-2sm">
          <summary className="flex cursor-pointer justify-between gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>Project memory, {new Date(delivery.createdAt).toLocaleString()}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              ~{formatTokens(delivery.tokens)} tokens
            </span>
          </summary>
          <pre className="pt-1.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
            {delivery.text}
          </pre>
        </details>
      ))}
      {hasEarlier && (
        <p className="text-xs text-muted-foreground">
          Counts the part of the conversation that is loaded here. There are earlier messages.
        </p>
      )}
    </Section>
  )
}

function Reported({ session, usage }: { readonly session: Session; readonly usage: SessionUsage }) {
  const { context } = usage
  const name = PROVIDER_NAMES[session.provider]
  return (
    <Section title={`Reported by ${name}`}>
      <Part
        name="In use"
        size={context === null ? "Unknown" : `${formatTokens(context.usedTokens)} tokens`}
      />
      <Part
        name="Limit"
        size={context === null ? "Unknown" : `${formatTokens(context.maxTokens)} tokens`}
      />
      <Part name="Its own instructions, tools and summaries" size="Unknown" />
      <p className="text-xs text-muted-foreground">
        {context === null
          ? `${name} has not said how much context it uses. `
          : "The agent may have shortened what was sent before. "}
        Humanity can&apos;t see inside the provider.
      </p>
    </Section>
  )
}
