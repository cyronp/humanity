import {
  type RunningTask,
  type SessionEvent,
  TaskNotStopped,
  type TodoList,
} from "@humanity/contracts"
import {
  assistantText,
  at,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { failure } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./missionControl.ts"
import { ACME } from "./world.ts"

const FOLDER = "C:/Users/dev/.humanity/worktrees/p-acme/s-export"

const thread = session({
  id: "s-export",
  projectId: ACME,
  title: "Export reports as CSV",
  branch: "humanity/19fd-export-csv",
  inWorktree: true,
  worktreePath: FOLDER,
  status: "running",
  updatedAt: at(0),
})

const STEPS = [
  { content: "Read how reports are built", activeForm: "Reading how reports are built" },
  { content: "Add the CSV writer", activeForm: "Adding the CSV writer" },
  { content: "Serve it from /reports/export", activeForm: "Serving it from /reports/export" },
  {
    content: "Cover quoting, empty reports and very long rows in tests",
    activeForm: "Running the tests for quoting, empty reports and very long rows",
  },
  { content: "Document the endpoint", activeForm: "Documenting the endpoint" },
]

const todosAt = (current: number) =>
  STEPS.map((step, index) => ({
    ...step,
    status: index < current ? "completed" : index === current ? "in_progress" : "pending",
  }))

const listAt = (current: number, minute: number): TodoList => ({
  items: STEPS.map((step, index) => ({
    id: String(index + 1),
    text: step.content,
    doing: step.activeForm,
    status: index < current ? "completed" : index === current ? "in_progress" : "pending",
  })),
  updatedAt: at(minute),
})

const task = (id: string, extra: Partial<RunningTask>): RunningTask => ({
  id,
  toolUseId: null,
  kind: "command",
  title: "Start the dev server",
  agentType: null,
  background: true,
  activity: null,
  startedAt: at(-6),
  ...extra,
})

const SERVER = task("b1", {})
const EXPLORER = task("a1", {
  kind: "agent",
  title: "Check who calls the old exporter",
  agentType: "Explore",
  activity: "Searching the code",
  startedAt: at(-2),
})

const turn = (last: "running" | "succeeded") =>
  toolTurn(
    thread.id,
    [
      { id: "t-plan-1", name: "TodoWrite", input: { todos: todosAt(0) } },
      {
        id: "t-read",
        name: "Read",
        input: { file_path: `${FOLDER}/src/reports/queries.ts` },
        output: "1\texport const reports = () => []",
      },
      {
        id: "t-server",
        name: "Bash",
        input: {
          command: "npm run dev",
          description: "Start the dev server",
          run_in_background: true,
        },
        output: "Command running in background with ID: b1.",
      },
      { id: "t-plan-2", name: "TodoWrite", input: { todos: todosAt(1) } },
      {
        id: "t-write",
        name: "Write",
        input: {
          file_path: `${FOLDER}/src/reports/csv.ts`,
          content: "export const toCsv = () => ''\n",
        },
        output: "The file was created.",
      },
      {
        id: "t-agent",
        name: "Agent",
        input: {
          description: "Check who calls the old exporter",
          prompt: "Find every caller of the old exporter.",
          subagent_type: "Explore",
          run_in_background: true,
        },
        output: "Async agent launched.",
      },
      {
        id: "t-plan-3",
        name: "TodoWrite",
        input: { todos: todosAt(last === "running" ? 3 : 5) },
      },
      {
        id: "t-test",
        name: "Bash",
        input: { command: "npm test -- csv", description: "Run the CSV tests" },
        output: "12 passed",
        status: last,
      },
    ],
    -8,
  )

const view = (options: {
  readonly running: boolean
  readonly tasks: ReadonlyArray<RunningTask>
}) => {
  const steps = turn(options.running ? "running" : "succeeded")
  const shown = options.running ? thread : { ...thread, status: "idle" as const }
  return snapshot({
    session: shown,
    messages: [
      userText(thread.id, "Let people download any report as CSV.", -9),
      ...steps.messages,
      ...(options.running
        ? []
        : [
            assistantText(
              thread.id,
              "Every report has a **Download CSV** link now, served from `/reports/export`. The dev server is still up on port 4321.",
              -1,
            ),
            turnResult(thread.id, -0.5),
          ]),
    ],
    toolCalls: steps.toolCalls,
    contextUsed: 61_000,
    todos: listAt(options.running ? 3 : 5, -6.5),
    tasks: options.tasks,
  })
}

const withQueue = (event: SessionEvent, texts: ReadonlyArray<string>): SessionEvent =>
  event._tag === "Snapshot"
    ? {
        ...event,
        queued: texts.map((text) => ({ id: text, text, attachments: [], createdAt: at(-1) })),
      }
    : event

const scenario = (
  options: Parameters<typeof view>[0],
  extra: Parameters<typeof baseHandlers>[0]["extra"] = {},
  queued: ReadonlyArray<string> = [],
): Scenario => ({
  path: `/projects/${ACME}/sessions/${thread.id}`,
  handlers: baseHandlers({
    ...common,
    sessions: [
      options.running ? thread : { ...thread, status: "idle" as const },
      ...common.sessions,
    ],
    views: {
      ...common.views,
      [thread.id]: [withQueue(view(options), queued)],
    },
    extra: { ...common.extra, ...extra },
  }),
})

export const working: Readonly<Record<string, Scenario>> = {
  "working-plan": scenario({ running: true, tasks: [] }),
  "working-several": scenario({ running: true, tasks: [SERVER, EXPLORER] }),
  "working-queued": scenario({ running: true, tasks: [SERVER] }, {}, [
    "Also cover the empty export in the tests",
    "Then update the changelog",
  ]),
  "working-background": scenario({ running: false, tasks: [SERVER] }),
  "working-background-two": scenario({ running: false, tasks: [SERVER, EXPLORER] }),
  "working-stop-refused": scenario(
    { running: false, tasks: [SERVER] },
    {
      "Sessions.stopTask": () =>
        failure(
          new TaskNotStopped({ reason: "It could not be stopped: the agent did not answer." }),
        ),
    },
  ),
  "working-finished": scenario({ running: false, tasks: [] }),
}
