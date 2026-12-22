import { useAtomValue } from "@effect/atom-react"
import {
  type AgentProvider,
  HUMANITY_MCP_SERVER,
  isThreadControlToolName,
  OPEN_THREAD_TOOL,
  openedThreadIn,
  parseMcpToolName,
  PROVIDER_NAMES,
  SessionId,
  THREAD_RESULT_TOOL,
  type ThreadControlToolName,
} from "@humanity/contracts"
import { Link } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import {
  FileDiff,
  GitBranch,
  Hourglass,
  ListTree,
  MessageSquarePlus,
  Send,
  SquareX,
} from "lucide-react"
import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { CodeBlock } from "../CodeBlock.tsx"
import { Markdown } from "@/features/chat/Markdown"
import { allSessionsAtom } from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { stringField } from "../inputs.ts"
import type { ToolRenderer } from "../registry.ts"
import { DetailSection, OutputText } from "./common.tsx"

const providerName = (provider: string | undefined): string | undefined =>
  provider !== undefined && Object.hasOwn(PROVIDER_NAMES, provider)
    ? PROVIDER_NAMES[provider as AgentProvider]
    : provider

export const threadRenderer: ToolRenderer = {
  name: "Thread",
  match: (toolName) => toolName === OPEN_THREAD_TOOL,
  Summary: ({ input, call }) => (
    <span className="flex min-w-0 items-center gap-1.5">
      <MessageSquarePlus className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0 text-muted-foreground">
        {call?.status === "succeeded" ? "Opened thread" : "Open thread"}
      </span>
      <span className="truncate">
        {stringField(input, "title") ?? stringField(input, "prompt")}
      </span>
      {worktreeAsked(input) && (
        <Badge variant="outline" className="shrink-0 gap-1 font-normal">
          <GitBranch className="size-3" />
          worktree
        </Badge>
      )}
      {call?.status === "succeeded" && call.output !== null && (
        <OpenedThreadStatus text={call.output.content} />
      )}
    </span>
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
            <div className="rounded-md border bg-muted/40 p-2">
              <Markdown text={prompt} />
            </div>
          </DetailSection>
        )}
        {call?.output != null &&
          (call.output.isError ? (
            <DetailSection label="Error">
              <OutputText text={call.output.content} error />
            </DetailSection>
          ) : (
            <DetailSection label="Result">
              <div className="rounded-md border p-2">
                <Markdown text={call.output.content} />
              </div>
            </DetailSection>
          ))}
      </div>
    )
  },
}

export const threadResultRenderer: ToolRenderer = {
  name: "Thread result",
  match: (toolName) => toolName === THREAD_RESULT_TOOL,
  Summary: ({ input, call }) => {
    const threadId = stringField(input, "thread_id")
    const waits =
      input !== null && typeof input === "object" && Reflect.get(input, "wait") !== false
    const done = call !== undefined && call.status !== "running"
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <Hourglass className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-muted-foreground">
          {!waits ? "Read thread" : done ? "Waited for thread" : "Waiting for thread"}
        </span>
        {threadId !== undefined && <ThreadTitle sessionId={SessionId.make(threadId)} />}
        {threadId !== undefined && <ChildStatus sessionId={SessionId.make(threadId)} />}
      </span>
    )
  },
  Detail: ({ call }) =>
    call?.output == null ? null : (
      <DetailSection label={call.output.isError ? "Error" : "Result"}>
        {call.output.isError ? (
          <OutputText text={call.output.content} error />
        ) : (
          <div className="rounded-md border p-2">
            <Markdown text={call.output.content} />
          </div>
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
    <Link
      to="/projects/$projectId/sessions/$sessionId"
      params={{ projectId: session.projectId, sessionId: session.id }}
      onClick={(event) => event.stopPropagation()}
      className="truncate text-file-ref underline-offset-2 hover:underline"
    >
      {session.title}
    </Link>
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
    icon: <ListTree className="size-3.5 shrink-0 text-muted-foreground" />,
    done: "Listed the threads it opened",
    doing: "Listing the threads it opened",
  },
  thread_send: {
    icon: <Send className="size-3.5 shrink-0 text-muted-foreground" />,
    done: "Sent a message to",
    doing: "Sending a message to",
  },
  thread_diff: {
    icon: <FileDiff className="size-3.5 shrink-0 text-muted-foreground" />,
    done: "Read the changes of",
    doing: "Reading the changes of",
  },
  thread_cancel: {
    icon: <SquareX className="size-3.5 shrink-0 text-muted-foreground" />,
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
  Summary: ({ toolName, input, call }) => {
    const tool = controlToolOf(toolName) ?? "thread_list"
    const shown = CONTROL[tool]
    const threadId = stringField(input, "thread_id")
    const totals =
      tool === "thread_diff" && call?.output != null && !call.output.isError
        ? diffTotalsIn(call.output.content)
        : undefined
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        {shown.icon}
        <span className="shrink-0 text-muted-foreground">
          {call === undefined || call.status === "running" ? shown.doing : shown.done}
        </span>
        {threadId !== undefined && <ThreadTitle sessionId={SessionId.make(threadId)} />}
        {totals !== undefined && (
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{totals}</span>
        )}
        {threadId !== undefined && <ChildStatus sessionId={SessionId.make(threadId)} />}
      </span>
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
            <div className="rounded-md border bg-muted/40 p-2">
              <Markdown text={prompt} />
            </div>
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
      <ul className="divide-y rounded-md border">
        {rows.map((row) =>
          row === null ? null : (
            <li key={row[1]} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
              <ThreadTitle sessionId={SessionId.make(row[1] ?? "")} />
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {(row[3] ?? "")
                  .split(" · ")
                  .filter((part, index) => index !== 1)
                  .join(" · ")}
              </span>
              <ChildStatus sessionId={SessionId.make(row[1] ?? "")} />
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
    <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">
      <ThreadStatus status={child.status} />
    </span>
  )
}
