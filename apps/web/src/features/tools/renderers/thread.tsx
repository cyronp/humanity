import { useAtomValue } from "@effect/atom-react"
import {
  type AgentProvider,
  type AppToolName,
  HUMANITY_MCP_SERVER,
  isAppToolName,
  isThreadControlToolName,
  OPEN_THREAD_TOOL,
  openedThreadIn,
  parseMcpToolName,
  PROVIDER_NAMES,
  SessionId,
  THREAD_RESULT_TOOL,
  type ThreadControlToolName,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import {
  BookOpenText,
  FileDiff,
  FolderPen,
  Gauge,
  GitBranch,
  Hourglass,
  ListTree,
  MessageSquarePlus,
  NotebookText,
  Search,
  Send,
  SquareX,
} from "lucide-react"
import type { ReactNode } from "react"
import { Hint } from "@/components/Hint"
import { Badge } from "@/components/ui/badge"
import { CodeBlock } from "../CodeBlock.tsx"
import { Markdown } from "@/features/chat/Markdown"
import { ThreadAnchor } from "@/features/panes/ThreadAnchor"
import { allSessionsAtom } from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { stringField } from "../inputs.ts"
import { said, type ToolRenderer } from "../registry.ts"
import { DetailSection, Line, OutputText } from "./common.tsx"

const providerName = (provider: string | undefined): string | undefined =>
  provider !== undefined && Object.hasOwn(PROVIDER_NAMES, provider)
    ? PROVIDER_NAMES[provider as AgentProvider]
    : provider

export const threadRenderer: ToolRenderer = {
  name: "Thread",
  match: (toolName) => toolName === OPEN_THREAD_TOOL,
  Icon: () => <MessageSquarePlus />,
  Summary: ({ input, call, state }) => (
    <Line
      verb={said(state, { doing: "Opening thread", done: "Opened thread", asked: "Open thread" })}
    >
      <span className="truncate">
        {stringField(input, "title") ?? stringField(input, "prompt")}
      </span>
      {worktreeAsked(input) && (
        <Badge variant="outline" className="shrink-0 gap-1 self-center font-normal">
          <GitBranch className="size-3" />
          worktree
        </Badge>
      )}
      {call?.status === "succeeded" && call.output !== null && (
        <OpenedThreadStatus text={call.output.content} />
      )}
    </Line>
  ),
  Detail: ({ input, call }) => {
    const prompt = stringField(input, "prompt")
    const runsOn = [
      providerName(stringField(input, "provider")),
      stringField(input, "model"),
      stringField(input, "effort"),
    ]
      .filter((part) => part !== undefined)
      .join(" · ")
    return (
      <div className="flex flex-col gap-2">
        {runsOn !== "" && (
          <DetailSection label="Runs on">
            <p>{runsOn}</p>
          </DetailSection>
        )}
        {prompt !== undefined && (
          <DetailSection label="Prompt">
            <Markdown text={prompt} />
          </DetailSection>
        )}
        {call?.output != null &&
          (call.output.isError ? (
            <DetailSection label="Error">
              <OutputText text={call.output.content} error />
            </DetailSection>
          ) : (
            <DetailSection label="Result">
              <Markdown text={call.output.content} />
            </DetailSection>
          ))}
      </div>
    )
  },
}

export const threadResultRenderer: ToolRenderer = {
  name: "Thread result",
  match: (toolName) => toolName === THREAD_RESULT_TOOL,
  Icon: () => <Hourglass />,
  Summary: ({ input, call }) => {
    const threadId = stringField(input, "thread_id")
    const waits =
      input !== null && typeof input === "object" && Reflect.get(input, "wait") !== false
    const done = call !== undefined && call.status !== "running"
    return (
      <Line verb={!waits ? "Read thread" : done ? "Waited for thread" : "Waiting for thread"}>
        {threadId !== undefined && <ThreadTitle sessionId={SessionId.make(threadId)} />}
        {threadId !== undefined && <ChildStatus sessionId={SessionId.make(threadId)} />}
      </Line>
    )
  },
  Detail: ({ call }) =>
    call?.output == null ? null : (
      <DetailSection label={call.output.isError ? "Error" : "Result"}>
        {call.output.isError ? (
          <OutputText text={call.output.content} error />
        ) : (
          <Markdown text={call.output.content} />
        )}
      </DetailSection>
    ),
}

const worktreeAsked = (input: unknown) =>
  input !== null && typeof input === "object" && Reflect.get(input, "worktree") === true

function ThreadTitle({ sessionId }: { readonly sessionId: SessionId }) {
  const sessions = useAtomValue(allSessionsAtom)
  const session = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((each) => each.id === sessionId)
    : undefined
  if (session === undefined) return <span className="truncate">{sessionId}</span>
  return (
    <Hint label="Alt+click to open beside">
      <ThreadAnchor
        thread={session}
        onClick={(event) => event.stopPropagation()}
        className="truncate text-file-ref underline-offset-2 hover:underline"
      >
        {session.title}
      </ThreadAnchor>
    </Hint>
  )
}

const controlToolOf = (toolName: string): ThreadControlToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  return parsed?.server === HUMANITY_MCP_SERVER && isThreadControlToolName(parsed.tool)
    ? parsed.tool
    : undefined
}

const CONTROL: Readonly<
  Record<
    ThreadControlToolName,
    { readonly icon: ReactNode; readonly done: string; readonly doing: string }
  >
> = {
  thread_list: {
    icon: <ListTree />,
    done: "Listed the threads it opened",
    doing: "Listing the threads it opened",
  },
  thread_send: {
    icon: <Send />,
    done: "Sent a message to",
    doing: "Sending a message to",
  },
  thread_diff: {
    icon: <FileDiff />,
    done: "Read the changes of",
    doing: "Reading the changes of",
  },
  thread_cancel: {
    icon: <SquareX />,
    done: "Stopped",
    doing: "Stopping",
  },
}

const CHILD_LINE = /^(\S+) "([^"]*)" · (.*)$/

const diffTotalsIn = (text: string) => /changed (\d+ files? \+\d+ -\d+)/.exec(text)?.[1]

const unifiedDiffIn = (text: string) => {
  const start = text.indexOf("\ndiff --git ")
  const fallback = text.search(/\n--- /)
  const at = start === -1 ? fallback : start
  return at === -1 ? undefined : text.slice(at + 1)
}

export const threadControlRenderer: ToolRenderer = {
  name: "Thread control",
  match: (toolName) => controlToolOf(toolName) !== undefined,
  Icon: ({ toolName }) => CONTROL[controlToolOf(toolName) ?? "thread_list"].icon,
  Summary: ({ toolName, input, call }) => {
    const tool = controlToolOf(toolName) ?? "thread_list"
    const shown = CONTROL[tool]
    const threadId = stringField(input, "thread_id")
    const totals =
      tool === "thread_diff" && call?.output != null && !call.output.isError
        ? diffTotalsIn(call.output.content)
        : undefined
    return (
      <Line verb={call === undefined || call.status === "running" ? shown.doing : shown.done}>
        {threadId !== undefined && <ThreadTitle sessionId={SessionId.make(threadId)} />}
        {totals !== undefined && (
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{totals}</span>
        )}
        {threadId !== undefined && <ChildStatus sessionId={SessionId.make(threadId)} />}
      </Line>
    )
  },
  Detail: ({ toolName, input, call }) => {
    const tool = controlToolOf(toolName)
    const output = call?.output
    const prompt = tool === "thread_send" ? stringField(input, "prompt") : undefined
    return (
      <div className="flex flex-col gap-2">
        {prompt !== undefined && (
          <DetailSection label="Message">
            <Markdown text={prompt} />
          </DetailSection>
        )}
        {output != null &&
          (output.isError ? (
            <DetailSection label="Error">
              <OutputText text={output.content} error />
            </DetailSection>
          ) : tool === "thread_list" ? (
            <ChildList text={output.content} />
          ) : tool === "thread_diff" ? (
            <ChildDiff text={output.content} />
          ) : (
            <DetailSection label="Result">
              <OutputText text={output.content} />
            </DetailSection>
          ))}
      </div>
    )
  },
}

const appToolOf = (toolName: string): AppToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  return parsed?.server === HUMANITY_MCP_SERVER && isAppToolName(parsed.tool)
    ? parsed.tool
    : undefined
}

const APP: Readonly<
  Record<AppToolName, { readonly icon: ReactNode; readonly done: string; readonly doing: string }>
> = {
  thread_search: { icon: <Search />, done: "Searched threads", doing: "Searching threads" },
  thread_read: { icon: <BookOpenText />, done: "Read thread", doing: "Reading thread" },
  thread_organize: { icon: <FolderPen />, done: "Organized", doing: "Organizing" },
  usage_status: {
    icon: <Gauge />,
    done: "Checked the plan's limits",
    doing: "Checking the plan's limits",
  },
  memory_search: { icon: <NotebookText />, done: "Searched memory", doing: "Searching memory" },
}

const flag = (input: unknown, name: string): boolean | undefined => {
  const value =
    input !== null && typeof input === "object" ? (Reflect.get(input, name) as unknown) : undefined
  return typeof value === "boolean" ? value : undefined
}

const organized = (input: unknown): { readonly done: string; readonly doing: string } => {
  const title = stringField(input, "title")
  const pinned = flag(input, "pinned")
  const archived = flag(input, "archived")
  const unread = flag(input, "unread")
  const asked = [title, pinned, archived, unread].filter((each) => each !== undefined)
  if (asked.length !== 1) return APP.thread_organize
  if (title !== undefined) return { done: "Renamed", doing: "Renaming" }
  if (pinned !== undefined) {
    return pinned ? { done: "Pinned", doing: "Pinning" } : { done: "Unpinned", doing: "Unpinning" }
  }
  if (archived !== undefined) {
    return archived
      ? { done: "Archived", doing: "Archiving" }
      : { done: "Unarchived", doing: "Unarchiving" }
  }
  return unread === true
    ? { done: "Marked as unread", doing: "Marking as unread" }
    : { done: "Marked as read", doing: "Marking as read" }
}

export const appToolRenderer: ToolRenderer = {
  name: "App tool",
  match: (toolName) => appToolOf(toolName) !== undefined,
  Icon: ({ toolName }) => APP[appToolOf(toolName) ?? "thread_search"].icon,
  Summary: ({ toolName, input, call }) => {
    const tool = appToolOf(toolName) ?? "thread_search"
    const shown = tool === "thread_organize" ? organized(input) : APP[tool]
    const threadId = stringField(input, "thread_id")
    const query = stringField(input, "query")
    return (
      <Line verb={call === undefined || call.status === "running" ? shown.doing : shown.done}>
        {threadId !== undefined && <ThreadTitle sessionId={SessionId.make(threadId)} />}
        {threadId === undefined && tool === "thread_organize" && (
          <span className="truncate">this thread</span>
        )}
        {query !== undefined && <span className="truncate text-muted-foreground">“{query}”</span>}
      </Line>
    )
  },
  Detail: ({ call }) =>
    call?.output == null ? null : (
      <DetailSection label={call.output.isError ? "Error" : "Result"}>
        <OutputText text={call.output.content} error={call.output.isError} />
      </DetailSection>
    ),
}

function ChildList({ text }: { readonly text: string }) {
  const rows = text.split("\n").map((line) => CHILD_LINE.exec(line))
  if (rows.some((row) => row === null)) {
    return (
      <DetailSection label="Result">
        <OutputText text={text} />
      </DetailSection>
    )
  }
  return (
    <DetailSection label="Threads">
      <ul>
        {rows.map((row) =>
          row === null ? null : (
            <li key={row[1]} className="flex min-w-0 items-center gap-2 py-1">
              <ThreadTitle sessionId={SessionId.make(row[1] ?? "")} />
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {(row[3] ?? "")
                  .split(" · ")
                  .filter((part, index) => index !== 1)
                  .join(" · ")}
              </span>
              <span className="ml-auto flex shrink-0">
                <ChildStatus sessionId={SessionId.make(row[1] ?? "")} />
              </span>
            </li>
          ),
        )}
      </ul>
    </DetailSection>
  )
}

function ChildDiff({ text }: { readonly text: string }) {
  const diff = unifiedDiffIn(text)
  const summary = diff === undefined ? text : text.slice(0, text.length - diff.length).trim()
  return (
    <>
      <DetailSection label="Files">
        <OutputText text={summary} />
      </DetailSection>
      {diff !== undefined && (
        <DetailSection label="Diff">
          <CodeBlock code={diff} language="diff" maxLines={200} />
        </DetailSection>
      )}
    </>
  )
}

function OpenedThreadStatus({ text }: { readonly text: string }) {
  const opened = openedThreadIn(text)
  return opened === undefined ? null : <ChildStatus sessionId={opened.sessionId} />
}

function ChildStatus({ sessionId }: { readonly sessionId: SessionId }) {
  const sessions = useAtomValue(allSessionsAtom)
  const child = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((session) => session.id === sessionId)
    : undefined
  if (child === undefined) return null
  return (
    <span className="shrink-0 self-center text-xs text-muted-foreground">
      <ThreadStatus status={child.status} />
    </span>
  )
}
