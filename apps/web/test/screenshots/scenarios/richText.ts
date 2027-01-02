import { type ForgeLookup, pastedText } from "@humanity/contracts"
import {
  assistantText,
  at,
  message,
  type Scenario,
  session,
  snapshot,
  turnResult,
} from "../fixtures.ts"
import { failure, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const thread = session({
  id: "s-rich",
  projectId: ACME,
  title: "Polish the chat box",
  branch: "feat/chat-box",
  worktreePath: "C:/Users/dev/code/acme-dashboard",
  updatedAt: at(0),
})

const said = (text: string, minute: number, mentions: ReadonlyArray<string> = []) =>
  message(thread.id, { _tag: "user", text, ...(mentions.length > 0 && { mentions }) }, minute)

const TRACE = [
  "TypeError: Cannot read properties of undefined (reading 'rows')",
  "    at exportRows (C:\\Users\\dev\\code\\acme-dashboard\\src\\reports\\export.ts:12:18)",
  "    at commitHook (C:\\Users\\dev\\code\\acme-dashboard\\node_modules\\react-dom\\index.js:88:4)",
  "    at async node:internal/process/task_queues:95:5",
  "    at main (file:///C:/Users/dev/code/acme-dashboard/src/main.tsx:4:1)",
].join("\n")

const asked = said(
  [
    "/humanity:review Make the box match https://github.com/pingdotgg/t3code/blob/main/apps/web/ChatView.tsx#L40-L62, see #71 and @src/reports/export.ts",
    "Keep `#5865f2` out of it, use #1a1a1e and rgb(88 166 255). It broke in src/main.tsx:4 on feat/chat-box, same as [Refactor auth](/projects/p-acme/sessions/s-auth). Docs: https://www.npmjs.com/package/@radix-ui/react-tooltip and http://localhost:5173/reports",
    "https://github.com/pingdotgg/t3code",
    "```ts\nexport const radius = 16\n```",
  ].join("\n\n"),
  -20,
  ["src/reports/export.ts"],
)

const attached = said(
  [
    "This is what I see:",
    TRACE,
    "1 check failed.\n\n`npm run test` failed with exit code 1:\n\n```\nexport.test.ts failed\n```\n\nFix what fails, then run the checks again.",
    "From terminal dev:\n\n```console\nready in 320 ms\n```",
    pastedText(Array.from({ length: 48 }, (_, line) => `row ${line}`).join("\n")),
  ].join("\n\n"),
  -12,
)

const reply = assistantText(
  thread.id,
  [
    "The box now uses `#1a1a1e` on `feat/chat-box`, which closes #71 (see acme/acme-dashboard#64 and src/reports/export.ts:12). The accent stays #5865f2.",
    "https://github.com/acme/acme-dashboard/pull/72",
    "Compared with [the radix docs](https://www.radix-ui.com/primitives/docs/components/tooltip) and https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter, the run is https://github.com/acme/acme-dashboard/actions/runs/912 and you can try /humanity:review next.",
    `\`\`\`\n${TRACE}\n\`\`\``,
  ].join("\n\n"),
  -4,
)

const SOURCE = `import { rows } from "./rows"

interface Options {
  readonly from: Date
  readonly to: Date
}

/** Every row of the report, newest first. */
export const exportRows = (options: Options) => {
  const table = rows(options)

  const lines = table.rows.map((row) => row.join(","))
  return lines.join("\\n")
}
`

const lookup = ({ link }: { readonly link: ForgeLookup }) => {
  const { forge, repo } = link.at
  const base = { forge, repo, url: `https://github.com/${repo}`, date: at(-300) }
  if (link._tag === "repo")
    return value({
      ...base,
      kind: "repo",
      number: null,
      title: "A minimal web interface for coding agents",
      state: null,
      author: null,
      ci: null,
    })
  if (link.number === 64) return failure({ _tag: "PullRequestUnavailable", reason: "Not found" })
  const pull = link.number === 72
  return value({
    ...base,
    kind: pull ? "pull" : "issue",
    number: link.number,
    title: pull
      ? "Match the chat box to the theme"
      : "The chat box looks see-through in a dark room",
    state: "open",
    author: "octocat",
    ci: pull ? "passing" : null,
  })
}

const chat = (messages: ReadonlyArray<ReturnType<typeof said>>): Scenario => ({
  path: "/projects/p-acme/sessions/s-rich",
  handlers: baseHandlers({
    projects,
    sessions: [thread, ...backgroundThreads],
    files: ["src/main.tsx", "src/reports/export.ts", "package.json"],
    views: {
      "s-rich": [snapshot({ session: thread, messages, toolCalls: [], contextUsed: 41_000 })],
    },
    extra: {
      "PullRequests.lookup": lookup,
      "PullRequests.home": () =>
        value({ forge: "github", host: "github.com", repo: "acme/acme-dashboard" }),
      "Sessions.latestReply": () =>
        value("The middleware now reads the session from the cookie. Two tests still fail."),
      "Files.read": () =>
        value({ _tag: "Text", path: "x", content: SOURCE, version: "1", bom: false }),
      "Extensions.list": () =>
        value({
          mcpServers: [],
          skills: [
            {
              name: "review",
              description: "Reads the open changes and says what could break.",
              source: "humanity",
              invocation: "/humanity:review",
              instructions: null,
              location: "~/.humanity/skills/review",
              nativeTo: ["claude-code"],
              enabled: true,
              keptBy: [],
            },
          ],
        }),
    },
  }),
})

export const richTextScenarios: Readonly<Record<string, Scenario>> = {
  "chat-rich-prompt": chat([asked]),
  "chat-rich-attached": chat([attached]),
  "chat-rich-reply": chat([said("Did it work?", -10), reply, turnResult(thread.id, -3)]),
}
