import {
  type Autonomy,
  OPEN_THREAD_TOOL,
  PLAN_TOOL_NAME,
  type Preset,
  PROTECTED_PATHS,
  SKILL_TOOL_NAME,
} from "@humanity/contracts"

const SYSTEM_PROMPT_APPEND = `You are running inside Humanity, an app where a human runs coding agents in threads.
The human chooses how much each thread does on its own. Depending on that, a file change, shell command or MCP tool may wait for them to allow or deny it.
When a tool call is denied, the message you receive is the human's decision and feedback. Follow it instead of retrying the same call.
You can show screenshots and images from the thread's folder inline using Markdown image syntax (\`![caption](path)\`), including paths returned by \`preview_screenshot\`. Link files you cite or produce with Markdown links (\`[name.ts:42](path/to/name.ts:42)\`) so the human can open them in Files.`

const OPEN_THREAD_APPEND = `
When the human asks you to open or start a new thread, use the ${OPEN_THREAD_TOOL} tool. Its description says whether you may open one on your own.`

export const AUTONOMY_EXPLAINED: Readonly<Record<Autonomy, string>> = {
  plan: `Plan first: explore and plan, but change nothing yet. Humanity refuses every file change; commands and other tools wait for the human, so use them only to look around. When you know what to do, show the whole plan with ${PLAN_TOOL_NAME}. The human starts the work from there, or says what to change.`,
  ask: "Ask me: every file change, command and tool that is not a read waits for the human to allow it.",
  accept_edits:
    "Accept edits: file changes in your folder run without asking; commands and other tools wait for the human.",
  auto: "Auto mode: your calls run without asking, except the sensitive and protected files below and a commit or push that would carry a secret.",
}

export interface WorkspaceContext {
  readonly autonomy: Autonomy
  readonly noProject?: boolean | undefined
  readonly folder: string
  readonly branch: string
  readonly inWorktree: boolean
  readonly defaultBranch: string
  readonly checks: ReadonlyArray<string>
  readonly sensitivePaths: ReadonlyArray<string>
}

const MAX_LISTED = 24

const listed = (items: ReadonlyArray<string>) =>
  items.length > MAX_LISTED
    ? `${items.slice(0, MAX_LISTED).join(", ")} and ${items.length - MAX_LISTED} more`
    : items.join(", ")

export const workspaceContext = (context: WorkspaceContext): string =>
  [
    "<humanity-workspace>",
    `Permissions: ${AUTONOMY_EXPLAINED[context.autonomy]} The human can change this while you work; Humanity tells you when they do.`,
    context.noProject === true
      ? `Folder: this thread has no project and no repository. ${context.folder} is a folder of its own, for the files you make: file changes stay inside it, while reads and commands can go anywhere on this computer.`
      : context.inWorktree
        ? `Folder: a git worktree of this thread's own at ${context.folder}, on branch ${context.branch}; the project's default branch is ${context.defaultBranch}. No other thread edits these files.`
        : `Folder: the project's checkout at ${context.folder}, on branch ${context.branch}. Other threads may work in this folder too, so expect files to change under you.`,
    "File changes outside that folder wait for the human in every mode, including in a scratch, notes or memory folder your own tools gave you. Put temporary files inside the folder and delete them when you are done.",
    ...(context.noProject === true
      ? []
      : [
          context.checks.length === 0
            ? "Checks: the human set none for this project."
            : `Checks: ${context.checks.join(", ")}. Run them with run_checks before you say you are done.`,
        ]),
    ...(context.sensitivePaths.length === 0
      ? []
      : [
          `Sensitive files, asked about in every mode, even to read: ${listed(context.sensitivePaths)}.`,
        ]),
    `Protected paths, whose changes the human always reviews: ${listed(PROTECTED_PATHS)}.`,
    "</humanity-workspace>",
  ].join("\n")

/** A preset for the agent: names only, so it reads each skill as it is now. */
export const presetContext = (
  preset: Preset,
  available: { readonly skills: ReadonlySet<string>; readonly servers: ReadonlySet<string> },
): string => {
  const skills = preset.skills.filter((skill) => available.skills.has(skill.name))
  const named = (use: Preset["skills"][number]["use"]) =>
    skills.filter((skill) => skill.use === use).map((skill) => skill.name)
  const first = named("first")
  const optional = named("optional")
  const servers = preset.mcpServers.filter((name) => available.servers.has(name))
  return [
    "<humanity-preset>",
    `This thread uses the human's "${preset.name}" preset${preset.description === "" ? "." : `: ${preset.description}`}`,
    ...(first.length === 0
      ? []
      : [
          `Read these skills in full before you start, unless you already did in this thread: ${first.join(", ")}.`,
        ]),
    ...(optional.length === 0
      ? []
      : [`Use these skills only when the task needs them: ${optional.join(", ")}.`]),
    ...(skills.length === 0
      ? []
      : [
          `Open a skill by its name with your own skill tool, or with ${SKILL_TOOL_NAME} when yours does not have it.`,
        ]),
    ...(servers.length === 0 ? [] : [`MCP servers for this work: ${servers.join(", ")}.`]),
    ...(preset.instructions === "" ? [] : ["Instructions:", preset.instructions]),
    "</humanity-preset>",
  ].join("\n")
}

export const systemPromptAppend = (offersOpenThread: boolean, workspace?: string): string =>
  [
    SYSTEM_PROMPT_APPEND + (offersOpenThread ? OPEN_THREAD_APPEND : ""),
    ...(workspace === undefined ? [] : [workspace]),
  ].join("\n\n")

export const AUTONOMY_NOTE_PREFIX = "[Humanity] The human changed this thread's permissions."

export const autonomyChangedNote = (autonomy: Autonomy): string =>
  `${AUTONOMY_NOTE_PREFIX} ${AUTONOMY_EXPLAINED[autonomy]}`

export const PLAN_FIRST_REMINDER = `[Humanity] This thread is in Plan first mode: change no files, and show the plan with ${PLAN_TOOL_NAME} when it is ready.`

export const PLAN_FIRST_REFUSAL = `Nothing was changed: this thread is in Plan first mode, so no file changes until the human accepts a plan. Show it with ${PLAN_TOOL_NAME}; the human starts the work from there. Do not try another way around it.`
