import { useReadingPosition } from "./useReadingPosition.ts"
import { ChecksLine } from "./ChecksLine.tsx"
import {
  type TranscriptApproval,
  type Attachment,
  type ChatMessage,
  type MessageContent,
  PROVIDER_NAMES,
  RESTART_NOTICE,
  type SessionId,
  type ToolCall,
  type TurnChanges,
  withoutGoalSignal,
} from "@humanity/contracts"
import {
  ArrowRight,
  Eye,
  GitFork,
  History,
  Info,
  RotateCcw,
  Terminal as TerminalIcon,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import { useAtomValue } from "@effect/atom-react"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Hint } from "@/components/Hint"
import { allSessionsAtom, sessionDraftAtom } from "@/features/session/atoms"
import {
  type CSSProperties,
  Fragment,
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Message, MessageContent as MessageBody } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller"
import { modelDisplayName } from "@/features/providers/models"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { ThreadAnchor } from "@/features/panes/ThreadAnchor"
import { plansIn, shownPlan, waitingPlan } from "@/features/plans/plans"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { threadPlace, ThreadKeepsContext, useKeepsOf, useOpenKeep } from "@/features/keep/atoms"
import { KeepButton, RuleOffer } from "@/features/keep/KeepButton"
import { KeptHere } from "@/features/keep/KeptHere"
import { soundsLikeRule } from "@/features/workflow/offers"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { StepRow } from "@/features/tools/StepRow"
import { AgentTurn, type AgentTurnProps } from "./AgentTurn.tsx"
import { LiveStep } from "./TurnTrace.tsx"
import { CliHandoffLine } from "./CliHandoffLine.tsx"
import { CiteSelection } from "./CiteSelection.tsx"
import { useChatThread } from "./chatThread.ts"
import { CollapsibleText } from "./CollapsibleText.tsx"
import { MessageAttachments } from "./attachments.tsx"
import { readSentMessage } from "./sentBlocks.ts"
import { SentBlocks } from "./SentBlocks.tsx"
import { SentText } from "./SentText.tsx"
import { HandoffDialog } from "./HandoffDialog.tsx"
import { Markdown } from "./Markdown.tsx"
import { PlanInView } from "./PlanInView.tsx"
import { PromptIndex } from "./PromptIndex.tsx"
import {
  type TranscriptActions,
  TranscriptActionsContext,
  rewindSummary,
  turnEnds,
  undoableRewinds,
  useTranscriptActions,
} from "./transcriptActions.ts"
import {
  formatTokens,
  type HandoffWeight,
  handoffTokens,
  handoffWeight,
  providerSwitchDetail,
  providerSwitchStatus,
  providerSwitchSummary,
} from "./providerSwitch.ts"
import { sentMessage } from "./sentMessage.ts"
import { itemOfMessage, transcriptItems } from "./turns.ts"
import { useKeepEndVisible } from "./useKeepEndVisible.ts"
import { usePinToEndWhileSettling } from "./usePinToEndWhileSettling.ts"
import type { TranscriptFind } from "./transcriptIndex.ts"
import { TranscriptHighlights } from "./TranscriptHighlights.tsx"
import { glideBehavior, glideToItem } from "@/lib/motion"

type Content<Tag extends MessageContent["_tag"]> = Extract<MessageContent, { _tag: Tag }>

const JUST_SENT_MS = 2000
const FOCUS_HIGHLIGHT_MS = 2500
const FOCUS_SCROLL_MARGIN = 16
const END_GAP = 16
const EAGER_ITEMS = 4
const EAGER_STYLE: CSSProperties = { contentVisibility: "visible" }
const WINDOW_THRESHOLD = 60
const WINDOW_KEEP_TAIL = 40
const WINDOW_ROOT_MARGIN = "1200px 0px"
const DEFAULT_ITEM_HEIGHT = 160

const trimDraft = (text: string) => {
  const shown = withoutGoalSignal(text)
  return shown.trim() === "" ? "" : shown
}

export function MessageList({
  messages,
  toolCalls,
  draft: streamed,
  thinkingDraft: streamedThought,
  liveSessionId,
  working,
  approvals,
  worktreePath,
  empty,
  earlier,
  footer,
  bottomInset = 0,
  topInset,
  actions,
  turnChanges,
  onShowTurnChanges,
  focus,
  find,
  onFocusMissing,
  underPrompt,
  rewind,
  startAtTop = false,
}: {
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly draft?: string | undefined
  readonly thinkingDraft?: string | undefined
  /** When set and draft/thinkingDraft are omitted, subscribes directly to sessionDraftAtom. */
  readonly liveSessionId?: SessionId | undefined
  readonly working: boolean
  readonly approvals: ReadonlyMap<string, TranscriptApproval>
  readonly worktreePath: string
  readonly empty?: ReactNode
  readonly earlier?: ReactNode
  readonly footer?: ReactNode
  readonly bottomInset?: number
  readonly topInset?: number | undefined
  readonly actions?: TranscriptActions | undefined
  readonly turnChanges?: Readonly<Record<string, TurnChanges>> | undefined
  readonly onShowTurnChanges?: ((changes: TurnChanges) => void) | undefined
  readonly focus?: string | undefined
  readonly find?: TranscriptFind | undefined
  readonly onFocusMissing?: (() => void) | undefined
  /** Shown under the first prompt, or above everything while that prompt is not loaded. */
  readonly underPrompt?: ReactNode
  /** Asked under a message, with that message and all after it faded. */
  readonly rewind?: { readonly messageId: string; readonly card: ReactNode } | undefined
  readonly startAtTop?: boolean
}) {
  const usesLiveDraft = liveSessionId !== undefined && streamed === undefined
  // An agent can start with blank lines. Nothing is written until there is something to read.
  const draft = trimDraft(streamed ?? "")
  const thinkingDraft = trimDraft(streamedThought ?? "")
  const items = useMemo(() => transcriptItems(messages), [messages])
  const lastRule = useMemo(() => lastRuleIn(items), [items])
  const owners = useMemo(() => itemOfMessage(items), [items])
  const delivered = useMemo(() => deliveredSwitches(messages), [messages])
  const undoable = useMemo(() => undoableRewinds(messages), [messages])
  const turns = useMemo(() => turnEnds(messages), [messages])
  const plans = useMemo(() => plansIn(messages), [messages])
  const latestPlan = plans.at(-1)?.toolUseId
  const asked = useMemo(() => waitingPlan(approvals.values()), [approvals])
  const waiting = asked === undefined ? undefined : shownPlan(plans, asked.confirmation)
  const waitingItem = waiting === undefined ? undefined : owners.get(waiting.messageId)
  const provided = useMemo(() => ({ ...actions, onShowTurnChanges }), [actions, onShowTurnChanges])
  const thread = useChatThread()
  const lastAsked = messages.findLast((message) => message.content._tag === "user")?.id
  const keeps = useKeepsOf(thread?.projectId, `${lastAsked}:${working}`)
  const [highlighted, setHighlighted] = useState<string>()
  useEffect(() => {
    if (highlighted === undefined) return
    const timer = setTimeout(() => setHighlighted(undefined), FOCUS_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [highlighted])
  const last = items.at(-1)
  const liveTurn =
    working &&
    last?._tag === "turn" &&
    !last.messages.some((message) => message.content._tag === "result")
      ? last.id
      : undefined
  const focusedItem = focus === undefined ? undefined : owners.get(focus)
  const firstPrompt =
    earlier === undefined
      ? items.find((item) => item._tag === "message" && item.message.content._tag === "user")?.id
      : undefined
  const rewindFrom =
    rewind === undefined ? -1 : items.findIndex((item) => item.id === rewind.messageId)
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  const settles = focus === undefined && !startAtTop
  const restoring = useReadingPosition(thread?.id, viewport, settles && waitingItem === undefined)
  usePinToEndWhileSettling(viewport, content, settles && waitingItem === undefined && !restoring)
  useKeepEndVisible(viewport, content, bottomInset + END_GAP)
  return (
    <TranscriptActionsContext value={provided}>
      <ThreadKeepsContext value={keeps}>
        <MessageScrollerProvider autoScroll defaultScrollPosition={startAtTop ? "start" : "end"}>
          <MessageScroller className="overflow-visible">
            <MessageScrollerViewport
              ref={setViewport}
              className="w-[calc(100%+var(--under-tools,0px))] pr-(--under-tools,0px)"
            >
              <MessageScrollerContent
                ref={setContent}
                aria-label="Conversation"
                aria-busy={draft !== "" || working}
                className="mx-auto w-full max-w-3xl gap-4 px-4 pt-16"
                style={
                  {
                    paddingBottom: bottomInset + END_GAP,
                    "--dock": `${bottomInset + END_GAP}px`,
                    ...(topInset === undefined ? {} : { paddingTop: topInset }),
                  } as CSSProperties
                }
              >
                {items.length === 0 &&
                  empty !== undefined &&
                  (usesLiveDraft ? (
                    <LiveEmpty sessionId={liveSessionId} empty={empty} />
                  ) : draft === "" ? (
                    <MessageScrollerItem messageId="empty">{empty}</MessageScrollerItem>
                  ) : null)}
                {earlier !== undefined && (
                  <MessageScrollerItem messageId="earlier">{earlier}</MessageScrollerItem>
                )}
                {find && viewport && (
                  <TranscriptHighlights
                    viewport={viewport}
                    owners={owners}
                    find={find}
                    top={topInset ?? 0}
                    bottom={bottomInset + END_GAP}
                  />
                )}
                {focus !== undefined && find === undefined && (
                  <FocusMessage
                    focus={focus}
                    itemId={focusedItem ?? focus}
                    present={focusedItem !== undefined}
                    viewport={viewport}
                    onMissing={onFocusMissing}
                    onFocused={setHighlighted}
                  />
                )}
                {thread !== null && <GoToSent sessionId={thread.id} viewport={viewport} />}
                {settles && asked !== undefined && waitingItem !== undefined && (
                  <PlanInView
                    confirmationId={asked.confirmation.id}
                    itemId={waitingItem}
                    viewport={viewport}
                    inset={bottomInset + END_GAP}
                  />
                )}
                {underPrompt !== undefined && firstPrompt === undefined && (
                  <MessageScrollerItem messageId="under-prompt">{underPrompt}</MessageScrollerItem>
                )}
                <TranscriptItemsList
                  items={items}
                  viewport={viewport}
                  liveTurn={liveTurn}
                  liveSessionId={usesLiveDraft ? liveSessionId : undefined}
                  draft={draft}
                  thinkingDraft={thinkingDraft}
                  highlighted={highlighted}
                  focusedItem={focusedItem}
                  findTool={find?.hits[find.current]?.toolUseId}
                  revealTrace={find === undefined || find.hits[find.current]?.inTrace === true}
                  waitingItem={waitingItem}
                  firstPrompt={firstPrompt}
                  rewindFrom={rewindFrom}
                  rewindCard={rewind?.card}
                  underPrompt={underPrompt}
                  lastRule={lastRule}
                  delivered={delivered}
                  undoable={undoable}
                  turns={turns}
                  turnChanges={turnChanges}
                  toolCalls={toolCalls}
                  approvals={approvals}
                  worktreePath={worktreePath}
                  latestPlan={latestPlan}
                />
                {usesLiveDraft ? (
                  <LiveDraftTail
                    sessionId={liveSessionId}
                    working={working}
                    hasLiveTurn={liveTurn !== undefined}
                  />
                ) : (
                  <StaticDraftTail
                    draft={draft}
                    thinkingDraft={thinkingDraft}
                    working={working}
                    hasLiveTurn={liveTurn !== undefined}
                  />
                )}
                {thread !== null && <ThreadKeep sessionId={thread.id} />}
                {footer !== undefined && (
                  <MessageScrollerItem
                    messageId="footer"
                    style={EAGER_STYLE}
                    className="flex flex-col gap-4"
                  >
                    {footer}
                  </MessageScrollerItem>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            {thread !== null && viewport !== null && (
              <CiteSelection
                sessionId={thread.id}
                viewport={viewport}
                topInset={topInset ?? 48}
                bottomInset={bottomInset}
              />
            )}
            <MessageScrollerButton style={{ bottom: bottomInset + END_GAP }} />
            <PromptIndex
              viewport={viewport}
              items={items}
              working={working}
              earlier={earlier}
              bottomInset={bottomInset}
            />
          </MessageScroller>
        </MessageScrollerProvider>
      </ThreadKeepsContext>
    </TranscriptActionsContext>
  )
}

function LiveEmpty({
  sessionId,
  empty,
}: {
  readonly sessionId: SessionId
  readonly empty: ReactNode
}) {
  const { draft } = useAtomValue(sessionDraftAtom(sessionId))
  if (trimDraft(draft) !== "") return null
  return <MessageScrollerItem messageId="empty">{empty}</MessageScrollerItem>
}

function LiveAgentTurn({
  sessionId,
  ...props
}: Omit<AgentTurnProps, "writing" | "thinkingDraft"> & { readonly sessionId: SessionId }) {
  const { draft, thinkingDraft } = useAtomValue(sessionDraftAtom(sessionId))
  const trimmedDraft = trimDraft(draft)
  const trimmedThought = trimDraft(thinkingDraft)
  return (
    <AgentTurn
      {...props}
      writing={trimmedDraft !== ""}
      thinkingDraft={trimmedThought === "" ? undefined : trimmedThought}
    />
  )
}

function LiveDraftTail({
  sessionId,
  working,
  hasLiveTurn,
}: {
  readonly sessionId: SessionId
  readonly working: boolean
  readonly hasLiveTurn: boolean
}) {
  const { draft, thinkingDraft } = useAtomValue(sessionDraftAtom(sessionId))
  return (
    <StaticDraftTail
      draft={trimDraft(draft)}
      thinkingDraft={trimDraft(thinkingDraft)}
      working={working}
      hasLiveTurn={hasLiveTurn}
    />
  )
}

function StaticDraftTail({
  draft,
  thinkingDraft,
  working,
  hasLiveTurn,
}: {
  readonly draft: string
  readonly thinkingDraft: string
  readonly working: boolean
  readonly hasLiveTurn: boolean
}) {
  if (draft !== "") {
    return (
      <MessageScrollerItem messageId="draft">
        <Message>
          <MessageBody>
            <Markdown text={draft} size="reading" streaming />
          </MessageBody>
        </Message>
      </MessageScrollerItem>
    )
  }
  if (working && !hasLiveTurn) {
    return (
      <MessageScrollerItem messageId="working">
        {thinkingDraft !== "" ? (
          <LiveStep thought={thinkingDraft} />
        ) : (
          <StepRow running label="Working" />
        )}
      </MessageScrollerItem>
    )
  }
  return null
}

/**
 * Keeps far-offscreen historical turns lightweight on long transcripts (>60 items)
 * while keeping their MessageScrollerItem wrapper mounted with measured height so
 * scroll position, PromptIndex, and scrollToMessage remain intact.
 */
function DeferredItem({
  viewport,
  alwaysMounted,
  children,
}: {
  readonly viewport: HTMLDivElement | null
  readonly alwaysMounted: boolean
  readonly children: ReactNode
}) {
  const host = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(alwaysMounted)
  const [height, setHeight] = useState(DEFAULT_ITEM_HEIGHT)

  useEffect(() => {
    if (alwaysMounted || viewport === null || typeof IntersectionObserver === "undefined") return
    const node = host.current
    if (node === null) return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry === undefined) return
        if (entry.isIntersecting) {
          setVisible(true)
        } else {
          const measured = node.offsetHeight
          if (measured > 0) setHeight(measured)
          setVisible(false)
        }
      },
      { root: viewport, rootMargin: WINDOW_ROOT_MARGIN },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [alwaysMounted, viewport])

  if (alwaysMounted || viewport === null || typeof IntersectionObserver === "undefined") {
    return <>{children}</>
  }
  return (
    <div ref={host} style={visible ? undefined : { minHeight: height }}>
      {visible ? children : null}
    </div>
  )
}

const TranscriptItemsList = memo(function TranscriptItemsList({
  items,
  viewport,
  liveTurn,
  liveSessionId,
  draft,
  thinkingDraft,
  highlighted,
  focusedItem,
  findTool,
  revealTrace,
  waitingItem,
  firstPrompt,
  rewindFrom,
  rewindCard,
  underPrompt,
  lastRule,
  delivered,
  undoable,
  turns,
  turnChanges,
  toolCalls,
  approvals,
  worktreePath,
  latestPlan,
}: {
  readonly items: ReadonlyArray<TranscriptItem>
  readonly viewport: HTMLDivElement | null
  readonly liveTurn: string | undefined
  readonly liveSessionId: SessionId | undefined
  readonly draft: string
  readonly thinkingDraft: string
  readonly highlighted: string | undefined
  readonly focusedItem: string | undefined
  readonly findTool: string | undefined
  readonly revealTrace: boolean
  readonly waitingItem: string | undefined
  readonly firstPrompt: string | undefined
  readonly rewindFrom: number
  readonly rewindCard: ReactNode
  readonly underPrompt: ReactNode
  readonly lastRule: string | undefined
  readonly delivered: ReadonlySet<string>
  readonly undoable: ReadonlySet<string>
  readonly turns: ReturnType<typeof turnEnds>
  readonly turnChanges: Readonly<Record<string, TurnChanges>> | undefined
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly approvals: ReadonlyMap<string, TranscriptApproval>
  readonly worktreePath: string
  readonly latestPlan: string | undefined
}) {
  const latest = items.findLast((item) => item._tag === "turn")
  const windowing = items.length > WINDOW_THRESHOLD
  const eagerCutoff = items.length - WINDOW_KEEP_TAIL
  return (
    <>
      {items.map((item, index) => {
        const isLive = item.id === liveTurn
        const alwaysMounted =
          !windowing ||
          index >= eagerCutoff ||
          isLive ||
          item.id === focusedItem ||
          item.id === highlighted ||
          item.id === waitingItem ||
          item.id === firstPrompt ||
          (rewindFrom !== -1 && index === rewindFrom)
        const body = (
          <>
            {item._tag === "turn" ? (
              isLive && liveSessionId !== undefined ? (
                <LiveAgentTurn
                  latest={item === latest}
                  sessionId={liveSessionId}
                  messages={item.messages}
                  startedAt={item.startedAt}
                  live
                  focused={revealTrace && item.id === focusedItem}
                  findTool={item.id === focusedItem ? findTool : undefined}
                  end={turnEndOf(item.messages, turns)}
                  changes={changesOf(item.messages, turnChanges)}
                  toolCalls={toolCalls}
                  approvals={approvals}
                  worktreePath={worktreePath}
                  latestPlan={latestPlan}
                />
              ) : (
                <AgentTurn
                  latest={item === latest}
                  messages={item.messages}
                  startedAt={item.startedAt}
                  live={isLive}
                  writing={isLive && draft !== ""}
                  thinkingDraft={isLive ? thinkingDraft : undefined}
                  focused={revealTrace && item.id === focusedItem}
                  findTool={item.id === focusedItem ? findTool : undefined}
                  end={turnEndOf(item.messages, turns)}
                  changes={changesOf(item.messages, turnChanges)}
                  toolCalls={toolCalls}
                  approvals={approvals}
                  worktreePath={worktreePath}
                  latestPlan={latestPlan}
                />
              )
            ) : (
              <TranscriptEntry
                message={item.message}
                delivered={delivered.has(item.id)}
                undoable={undoable.has(item.id)}
                focused={item.id === focusedItem}
              />
            )}
            <KeptUnder item={item} rule={item.id === lastRule} />
          </>
        )
        return (
          <Fragment key={item.id}>
            <MessageScrollerItem
              data-turn-anchor={item.id}
              data-chat-images=""
              messageId={item.id}
              style={
                item.id === focusedItem || index >= items.length - EAGER_ITEMS
                  ? EAGER_STYLE
                  : undefined
              }
              className={cn(
                "rounded-lg ring-offset-4 ring-offset-background transition-[box-shadow,opacity] duration-[700ms,150ms] has-[[data-turn-footer]]:-mb-3",
                item.id === highlighted && "ring-2 ring-primary/40",
                rewindFrom !== -1 && index >= rewindFrom && "opacity-40",
              )}
            >
              {windowing && !alwaysMounted ? (
                <DeferredItem viewport={viewport} alwaysMounted={false}>
                  {body}
                </DeferredItem>
              ) : (
                body
              )}
            </MessageScrollerItem>
            {rewindCard !== undefined && index === rewindFrom && (
              <MessageScrollerItem messageId="rewind">{rewindCard}</MessageScrollerItem>
            )}
            {underPrompt !== undefined && item.id === firstPrompt && (
              <MessageScrollerItem messageId="under-prompt">{underPrompt}</MessageScrollerItem>
            )}
          </Fragment>
        )
      })}
    </>
  )
})

type TranscriptItem = ReturnType<typeof transcriptItems>[number]

const lastRuleIn = (items: ReadonlyArray<TranscriptItem>): string | undefined =>
  items.findLast(
    (item) =>
      item._tag === "message" &&
      item.message.content._tag === "user" &&
      soundsLikeRule(item.message.content.text),
  )?.id

/** What was kept from a prompt, or from the reply it got. */
const KeptUnder = memo(function KeptUnder({
  item,
  rule,
}: {
  readonly item: TranscriptItem
  /** Whether this is the last prompt that reads like a rule. */
  readonly rule: boolean
}) {
  if (item._tag === "turn") {
    const result = item.messages.find((message) => message.content._tag === "result")
    return result === undefined ? null : <KeptHere place={result.id} className="pt-0 pb-3" />
  }
  const { content, id } = item.message
  if (content._tag !== "user") return null
  return (
    <>
      {rule && <RuleOffer messageId={id} text={content.text} />}
      <KeptHere place={id} className="ml-auto w-full max-w-[85%]" />
    </>
  )
})

function GoToSent({
  sessionId,
  viewport,
}: {
  readonly sessionId: string
  readonly viewport: HTMLElement | null
}) {
  const { scrollToEnd } = useMessageScroller()
  useEffect(
    () =>
      sentMessage.listen(sessionId, () => {
        const left =
          viewport === null
            ? Infinity
            : viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
        scrollToEnd({ behavior: glideBehavior(left, viewport?.clientHeight ?? 0) })
      }),
    [sessionId, scrollToEnd, viewport],
  )
  return null
}

/** A card for the thread itself, opened from the command palette. */
function ThreadKeep({ sessionId }: { readonly sessionId: string }) {
  const place = threadPlace(sessionId)
  if (useOpenKeep(place) === undefined) return null
  return (
    <MessageScrollerItem messageId="keep">
      <KeptHere place={place} />
    </MessageScrollerItem>
  )
}

const changesOf = (
  messages: ReadonlyArray<ChatMessage>,
  changes: Readonly<Record<string, TurnChanges>> | undefined,
) => {
  if (changes === undefined) return undefined
  const result = messages.find((message) => message.content._tag === "result")
  return result === undefined ? undefined : changes[result.id]
}

const turnEndOf = (messages: ReadonlyArray<ChatMessage>, ends: ReturnType<typeof turnEnds>) => {
  const result = messages.find((message) => message.content._tag === "result")
  return result === undefined ? undefined : ends.get(result.id)
}

const deliveredSwitches = (messages: ReadonlyArray<ChatMessage>): ReadonlySet<string> => {
  const delivered = new Set<string>()
  let waiting: Array<string> = []
  for (const message of messages) {
    if (message.content._tag === "provider_switch") waiting.push(message.id)
    if (message.content._tag === "user") {
      for (const id of waiting) delivered.add(id)
      waiting = []
    }
  }
  return delivered
}

const TranscriptEntry = memo(function TranscriptEntry({
  message,
  delivered,
  undoable,
  focused,
}: {
  readonly message: ChatMessage
  readonly delivered: boolean
  readonly undoable: boolean
  readonly focused: boolean
}) {
  const content = message.content
  switch (content._tag) {
    case "user":
      return (
        <UserMessage
          message={message}
          sessionId={message.sessionId}
          text={content.text}
          attachments={content.attachments ?? []}
          mentions={content.mentions ?? NO_MENTIONS}
          fromCli={content.fromCli === true}
          focused={focused}
        />
      )
    case "notice":
      return content.forkedFrom !== undefined && content.level === "info" ? (
        <ForkLine from={content.forkedFrom} detail={content.text} />
      ) : content.text === RESTART_NOTICE ? (
        <RestartLine />
      ) : (
        <Notice content={content} />
      )
    case "provider_switch":
      return (
        <ProviderSwitchLine sessionId={message.sessionId} content={content} delivered={delivered} />
      )
    case "rewind":
      return <RewindLine messageId={message.id} content={content} undoable={undoable} />
    case "cli_handoff":
      return <CliHandoffLine content={content} createdAt={message.createdAt} />
    case "checks":
      return <ChecksLine content={content} />
    default:
      return null
  }
})

const NO_MENTIONS: ReadonlyArray<string> = []

function UserMessage({
  message,
  sessionId,
  text,
  attachments,
  mentions,
  fromCli,
  focused,
}: {
  readonly message: ChatMessage
  readonly sessionId: SessionId
  readonly text: string
  readonly attachments: ReadonlyArray<Attachment>
  readonly mentions: ReadonlyArray<string>
  readonly fromCli: boolean
  readonly focused: boolean
}) {
  const { onRewind } = useTranscriptActions()
  const sent = useMemo(() => readSentMessage(text), [text])
  const [justSent] = useState(() => Date.now() - Date.parse(message.createdAt) < JUST_SENT_MS)
  return (
    <Message
      align="end"
      className={cn(
        "group/user",
        justSent && "animate-in duration-150 ease-out fade-in-0 slide-in-from-bottom-1",
      )}
    >
      <MessageBody>
        {attachments.length > 0 && (
          <MessageAttachments sessionId={sessionId} attachments={attachments} />
        )}
        {sent.blocks.length > 0 && <SentBlocks blocks={sent.blocks} />}
        <div className="flex items-start justify-end gap-1">
          <KeepButton
            messageId={message.id}
            text={text}
            from="human"
            className={cn("mt-1.5 aria-expanded:opacity-100", REVEAL_USER)}
          />
          <CopyButton text={text} label="Copy message" className={cn("mt-1.5", REVEAL_USER)} />
          {onRewind !== undefined && (
            <IconButton
              variant="muted"
              size="icon-xs"
              className={cn("mt-1.5", REVEAL_USER)}
              label="Rewind to before this message"
              onClick={() => onRewind(message)}
            >
              <History />
            </IconButton>
          )}
          {sent.text !== "" && (
            <Bubble variant="tinted" align="end" className="max-w-[85%]">
              <BubbleContent className="whitespace-pre-wrap">
                <CollapsibleText reveal={focused}>
                  <SentText text={sent.text} mentions={mentions} />
                </CollapsibleText>
              </BubbleContent>
            </Bubble>
          )}
        </div>
        {fromCli && (
          <span title="From the CLI" className="self-end text-muted-foreground">
            <TerminalIcon role="img" aria-label="From the CLI" className="size-3.5" />
          </span>
        )}
      </MessageBody>
    </Message>
  )
}

const REVEAL_USER =
  "opacity-0 transition-opacity group-focus-within/user:opacity-100 group-hover/user:opacity-100 pointer-coarse:opacity-100"

const WEIGHT_CLASS: Record<HandoffWeight, string> = {
  light: "bg-success/10 text-success",
  medium: "bg-warning/10 text-warning",
  heavy: "bg-destructive/10 text-destructive",
}

function ProviderSwitchLine({
  sessionId,
  content,
  delivered,
}: {
  readonly sessionId: SessionId
  readonly content: Content<"provider_switch">
  readonly delivered: boolean
}) {
  const { models } = useProviderModels()
  const [previewing, setPreviewing] = useState(false)
  const withAccount = (name: string, account: string | undefined) =>
    account === undefined ? name : `${name} (${account})`
  const names = {
    from: withAccount(
      content.fromModel === undefined
        ? PROVIDER_NAMES[content.from]
        : modelDisplayName(models[content.from], content.fromModel),
      content.fromAccount,
    ),
    to: withAccount(modelDisplayName(models[content.to], content.model), content.account),
  }
  const summary = providerSwitchSummary(content, names, delivered)
  const status = providerSwitchStatus(content, delivered)
  const tokens = handoffTokens(content)
  const icon = "inline-block size-3.5 align-[-0.2em]"
  return (
    <div role="separator" className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
      <span className="h-px min-w-4 flex-1 bg-border" />
      <span
        className="min-w-0 truncate whitespace-nowrap"
        title={`${summary}
${providerSwitchDetail(content)}`}
        aria-label={summary}
      >
        {content.fresh === true ? (
          <>
            <RotateCcw className="inline-block size-3 align-[-0.15em]" aria-hidden /> Fresh session
            of <ProviderIcon provider={content.to} className={icon} />{" "}
            <span className="font-medium text-foreground">{names.to}</span>
          </>
        ) : (
          <>
            <ProviderIcon provider={content.from} className={icon} /> {names.from}{" "}
            <ArrowRight className="inline-block size-3 align-[-0.15em]" aria-hidden />{" "}
            <ProviderIcon provider={content.to} className={icon} />{" "}
            <span className="font-medium text-foreground">{names.to}</span>
          </>
        )}
        {status !== "" && ` · ${status}`}
        {tokens !== undefined && (
          <>
            {" · "}
            <span
              className={cn(
                "inline-block rounded px-1.5 py-0.5 font-medium tabular-nums",
                WEIGHT_CLASS[handoffWeight(tokens)],
              )}
            >
              ~{formatTokens(tokens)} tokens
            </span>
          </>
        )}
      </span>
      {!delivered && content.included + (content.cut ?? 0) > 0 && (
        <Button variant="muted" size="xs" onClick={() => setPreviewing(true)}>
          <Eye />
          Preview
        </Button>
      )}
      <span className="h-px min-w-4 flex-1 bg-border" />
      {!delivered && previewing && (
        <HandoffDialog
          sessionId={sessionId}
          target={names.to}
          open={previewing}
          onClose={() => setPreviewing(false)}
        />
      )}
    </div>
  )
}

function Notice({ content }: { readonly content: Content<"notice"> }) {
  return (
    <Alert variant={content.level === "error" ? "destructive" : "default"}>
      {content.level === "info" ? <Info /> : <TriangleAlert />}
      <AlertDescription>{content.text}</AlertDescription>
    </Alert>
  )
}

function RestartLine() {
  return (
    <div role="separator" className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
      <span className="h-px min-w-4 flex-1 bg-border" />
      Humanity restarted
      <span className="h-px min-w-4 flex-1 bg-border" />
    </div>
  )
}

/** Where the copied conversation ends, with the way back to the thread it came from. */
function ForkLine({ from, detail }: { readonly from: SessionId; readonly detail: string }) {
  const sessions = useAtomValue(allSessionsAtom)
  const source = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((session) => session.id === from)
    : undefined
  return (
    <div role="separator" className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
      <span className="h-px min-w-4 flex-1 bg-border" />
      <span className="flex min-w-0 items-center gap-1.5" title={detail}>
        <GitFork className="size-3.5 shrink-0" aria-hidden />
        <span className="shrink-0">Forked from</span>
        {source === undefined ? (
          <span className="truncate">a thread that is gone</span>
        ) : (
          <Hint label="Alt+click to open beside">
            <ThreadAnchor
              thread={source}
              className="truncate rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {source.title}
            </ThreadAnchor>
          </Hint>
        )}
      </span>
      <span className="h-px min-w-4 flex-1 bg-border" />
    </div>
  )
}

function RewindLine({
  messageId,
  content,
  undoable,
}: {
  readonly messageId: string
  readonly content: Content<"rewind">
  readonly undoable: boolean
}) {
  const { onUndoRewind } = useTranscriptActions()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const summary = rewindSummary(content)
  const undo = async () => {
    if (onUndoRewind === undefined) return
    setPending(true)
    setError(undefined)
    setError(await onUndoRewind(messageId))
    setPending(false)
  }
  return (
    <div className="flex flex-col gap-1">
      <div role="separator" className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
        <span className="h-px min-w-4 flex-1 bg-border" />
        <History className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate whitespace-nowrap" title={summary}>
          {summary}
        </span>
        {undoable && onUndoRewind !== undefined && (
          <Button variant="muted" size="xs" disabled={pending} onClick={() => void undo()}>
            {pending ? <Spinner /> : <Undo2 />}
            Undo
          </Button>
        )}
        <span className="h-px min-w-4 flex-1 bg-border" />
      </div>
      {error !== undefined && <p className="text-center text-2sm text-destructive">{error}</p>}
    </div>
  )
}

function FocusMessage({
  focus,
  itemId,
  present,
  viewport,
  onMissing,
  onFocused,
}: {
  readonly focus: string
  readonly itemId: string
  readonly present: boolean
  readonly viewport: HTMLElement | null
  readonly onMissing: (() => void) | undefined
  readonly onFocused: (itemId: string) => void
}) {
  const { scrollToMessage } = useMessageScroller()
  const [done, setDone] = useState<string>()
  useEffect(() => {
    if (done === focus) return
    if (!present) {
      onMissing?.()
      return
    }
    const frame = requestAnimationFrame(() => {
      const behavior = glideToItem(viewport, itemId)
      if (!scrollToMessage(itemId, { behavior, scrollMargin: FOCUS_SCROLL_MARGIN })) return
      setDone(focus)
      onFocused(itemId)
    })
    return () => cancelAnimationFrame(frame)
  }, [done, focus, itemId, onFocused, onMissing, present, scrollToMessage, viewport])
  return null
}
