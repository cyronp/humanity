import type { AgentCommand, Autonomy, Skill } from "@humanity/contracts"
import {
  Archive,
  BookOpen,
  Bug,
  CheckCheck,
  Cpu,
  FileSearch,
  FlaskConical,
  Gauge,
  GitCommitHorizontal,
  GitPullRequest,
  Handshake,
  MessageSquarePlus,
  PackageSearch,
  PencilRuler,
  Plug,
  Shapes,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquareSlash,
  Target,
  WandSparkles,
  Wrench,
} from "lucide-react"
import type { ComponentType } from "react"
import { menuScore } from "@/features/extensions/prompt"

export type SlashCommandAction =
  | { readonly type: "autonomy"; readonly autonomy: Autonomy }
  | { readonly type: "model" }
  | { readonly type: "stash" }
  | { readonly type: "create-preset" }

export type SlashCommandExecution =
  | { readonly kind: "action"; readonly action: SlashCommandAction }
  | { readonly kind: "prefix"; readonly prefix: string }
  | { readonly kind: "prompt"; readonly text: string }

export interface SlashCommand {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly category: "thread" | "workflow" | "agent"
  readonly badge?: string | undefined
  readonly keywords: ReadonlyArray<string>
  readonly icon: ComponentType<{ readonly className?: string }>
  readonly run: SlashCommandExecution
  /** Whether this command requires an active thread (hidden on the new thread home box if true). */
  readonly threadOnly?: boolean | undefined
}

/** Offered where a thread can take a preset, until there is one to pick. */
export const CREATE_PRESET = "preset"

export const SLASH_COMMANDS: ReadonlyArray<SlashCommand> = [
  {
    name: "plan",
    title: "Plan first mode",
    description: "Switch to Plan first — explore and propose a plan before editing files.",
    category: "thread",
    badge: "mode",
    keywords: ["mode", "plan", "readonly", "design", "architecture"],
    icon: PencilRuler,
    run: { kind: "action", action: { type: "autonomy", autonomy: "plan" } },
  },
  {
    name: "auto",
    title: "Auto mode",
    description: "Switch to Auto mode — allow file edits and commands without asking.",
    category: "thread",
    badge: "mode",
    keywords: ["mode", "autonomy", "fast", "unattended"],
    icon: Sparkles,
    run: { kind: "action", action: { type: "autonomy", autonomy: "auto" } },
  },
  {
    name: "ask",
    title: "Ask me mode",
    description: "Switch to Ask me — confirm every file edit and command before it runs.",
    category: "thread",
    badge: "mode",
    keywords: ["mode", "approve", "careful", "confirm"],
    icon: ShieldCheck,
    run: { kind: "action", action: { type: "autonomy", autonomy: "ask" } },
  },
  {
    name: "accept-edits",
    title: "Accept edits mode",
    description: "Allow file changes automatically while still asking before running commands.",
    category: "thread",
    badge: "mode",
    keywords: ["mode", "edits", "autonomy"],
    icon: SlidersHorizontal,
    run: { kind: "action", action: { type: "autonomy", autonomy: "accept_edits" } },
  },
  {
    name: "model",
    title: "Switch model",
    description: "Open the model and reasoning effort picker for this thread.",
    category: "thread",
    badge: "action",
    keywords: ["provider", "claude", "codex", "effort", "reasoning"],
    icon: Cpu,
    threadOnly: true,
    run: { kind: "action", action: { type: "model" } },
  },
  {
    name: "side",
    title: "Side chat",
    description: "Ask a quick side question in a separate pane without cluttering this thread.",
    category: "thread",
    badge: "thread",
    keywords: ["btw", "aside", "question", "quick"],
    icon: MessageSquarePlus,
    threadOnly: true,
    run: { kind: "prefix", prefix: "/side " },
  },
  {
    name: "goal",
    title: "Autonomous goal",
    description: "Start, pause, resume, or clear a multi-turn goal loop until verified.",
    category: "thread",
    badge: "thread",
    keywords: ["loop", "overnight", "objective", "pause", "resume"],
    icon: Target,
    threadOnly: true,
    run: { kind: "prefix", prefix: "/goal " },
  },
  {
    name: "mcp",
    title: "MCP servers",
    description: "Pick a server for the agent to use.",
    category: "thread",
    keywords: ["tools", "servers", "integrations", "connectors"],
    icon: Plug,
    run: { kind: "prefix", prefix: "/mcp " },
  },
  {
    name: CREATE_PRESET,
    title: "Create a preset",
    description: "Skills, MCP servers and instructions for one kind of work.",
    category: "thread",
    keywords: ["preset", "skills", "mcp", "instructions"],
    icon: Shapes,
    run: { kind: "action", action: { type: "create-preset" } },
  },
  {
    name: "stash",
    title: "Stash draft",
    description: "Store or restore the current composer draft (Ctrl+S).",
    category: "thread",
    badge: "Ctrl+S",
    keywords: ["draft", "save", "restore", "swap"],
    icon: Archive,
    threadOnly: true,
    run: { kind: "action", action: { type: "stash" } },
  },
  {
    name: "review",
    title: "Code review",
    description:
      "Review uncommitted changes or the current branch diff for bugs, edge cases, and regressions.",
    category: "workflow",
    keywords: ["diff", "bugs", "audit", "pr", "check"],
    icon: FileSearch,
    run: {
      kind: "prompt",
      text: "Review the current uncommitted changes (or branch diff against main). Focus on bugs, edge cases, security issues, missing tests, and unintended behavior changes. Group findings by severity with exact file and line references.\n",
    },
  },
  {
    name: "fix",
    title: "Fix lint, types & tests",
    description:
      "Run the project's lint, typecheck, and test checks, diagnose failures, and fix root causes.",
    category: "workflow",
    keywords: ["checks", "lint", "typecheck", "test", "ci", "broken", "build"],
    icon: CheckCheck,
    run: {
      kind: "prompt",
      text: "Run the project's checks (lint, typecheck, and tests), diagnose any failures at their root cause, fix them cleanly, and re-run to confirm everything passes.\n",
    },
  },
  {
    name: "tests",
    title: "Write tests",
    description:
      "Add focused unit and integration tests covering edge cases for recent changes or referenced files.",
    category: "workflow",
    keywords: ["vitest", "unit", "coverage", "spec", "regression"],
    icon: FlaskConical,
    run: {
      kind: "prompt",
      text: "Write concise, high-value unit tests for the recent changes (or referenced files), covering happy paths, boundary conditions, and error cases. Run the test suite to verify they pass.\n",
    },
  },
  {
    name: "commit",
    title: "Prepare commit",
    description:
      "Inspect git status and diff, check for accidental leftovers or secrets, and prepare a clean commit.",
    category: "workflow",
    keywords: ["git", "stage", "diff", "conventional"],
    icon: GitCommitHorizontal,
    run: {
      kind: "prompt",
      text: "Inspect `git status` and `git diff`, verify there are no stray debug logs, unintended edits, or secrets, and propose a concise, clear commit message (and commit if I approve).\n",
    },
  },
  {
    name: "pr",
    title: "Draft pull request",
    description:
      "Summarize branch commits, key changes, verification steps, and risks into a crisp PR description.",
    category: "workflow",
    keywords: ["pull request", "github", "gitlab", "merge request", "summary"],
    icon: GitPullRequest,
    run: {
      kind: "prompt",
      text: "Inspect the commits and diff on this branch compared to the base branch, and draft a concise Pull Request title and description covering what changed, why, how it was verified, and any risks or follow-ups.\n",
    },
  },
  {
    name: "debug",
    title: "Debug root cause",
    description:
      "Reproduce the bug, trace the exact root cause, apply a minimal fix, and add a regression test.",
    category: "workflow",
    keywords: ["bug", "error", "crash", "trace", "investigate"],
    icon: Bug,
    run: {
      kind: "prompt",
      text: "Investigate and fix this bug systematically: first reproduce or pinpoint the root cause from the code/logs, explain what went wrong, apply a minimal targeted fix, and add a regression test.\n\nIssue: ",
    },
  },
  {
    name: "refactor",
    title: "Refactor cleanly",
    description:
      "Simplify structure, naming, and duplication without changing external behavior; verify with tests.",
    category: "workflow",
    keywords: ["simplify", "clean", "extract", "deduplicate"],
    icon: Wrench,
    run: {
      kind: "prompt",
      text: "Refactor the targeted code for clarity, maintainability, and minimal duplication without changing external behavior. Verify with lint, typecheck, and tests.\n\nTarget: ",
    },
  },
  {
    name: "explain",
    title: "Explain code",
    description:
      "Walk through how the referenced code works, its data flow, invariants, and gotchas.",
    category: "workflow",
    keywords: ["architecture", "understand", "walkthrough", "how"],
    icon: BookOpen,
    run: {
      kind: "prompt",
      text: "Explain how this code works: summarize its architecture, key data flow, non-obvious invariants, and potential gotchas concisely with file references.\n\nFocus: ",
    },
  },
  {
    name: "security",
    title: "Security audit",
    description:
      "Audit recent changes or referenced files for injection, auth, secret leaks, ReDoS, and permission flaws.",
    category: "workflow",
    keywords: ["vulnerability", "xss", "redos", "secrets", "permissions", "owasp"],
    icon: ShieldAlert,
    run: {
      kind: "prompt",
      text: "Perform a focused security review of the recent changes (or referenced files): check for injection, path traversal, auth/permission bypasses, ReDoS, secret exposure, and unsafe defaults. Report concrete issues and propose fixes.\n",
    },
  },
  {
    name: "perf",
    title: "Optimize performance",
    description:
      "Spot bottlenecks, unnecessary renders/allocations, or slow queries and propose measurable improvements.",
    category: "workflow",
    keywords: ["performance", "speed", "profile", "memory", "latency"],
    icon: Gauge,
    run: {
      kind: "prompt",
      text: "Analyze the referenced code or recent changes for performance bottlenecks (excessive re-renders, blocking I/O, quadratic loops, unnecessary allocations, or redundant queries) and implement measurable optimizations.\n\nArea: ",
    },
  },
  {
    name: "cleanup",
    title: "Clean up diff",
    description:
      "Remove dead code, stray console logs, unused imports, and tidy formatting in modified files.",
    category: "workflow",
    keywords: ["tidy", "dead code", "console", "unused", "polish"],
    icon: WandSparkles,
    run: {
      kind: "prompt",
      text: "Clean up the currently modified files: remove dead code, leftover debug logs, unused imports, and unnecessary comments while keeping behavior identical. Re-run lint and typecheck.\n",
    },
  },
  {
    name: "handoff",
    title: "Thread handoff",
    description:
      "Summarize progress, key decisions, modified files, and next steps for a clean handoff.",
    category: "workflow",
    keywords: ["summary", "recap", "continue", "notes", "status"],
    icon: Handshake,
    run: {
      kind: "prompt",
      text: "Write a crisp handoff summary of our work so far: what was completed, key design decisions, files modified, verification status, and the exact next steps.\n",
    },
  },
  {
    name: "deps",
    title: "Audit dependencies",
    description: "Check outdated or vulnerable dependencies and recommend safe upgrade paths.",
    category: "workflow",
    keywords: ["npm", "audit", "packages", "vulnerabilities", "outdated"],
    icon: PackageSearch,
    run: {
      kind: "prompt",
      text: "Check for dependency security vulnerabilities and critical outdated packages in this workspace, explain the impact, and recommend the safest upgrade path without unnecessary churn.\n",
    },
  },
]

/** What the thread's agent takes by itself, without what Humanity or a skill already offers. */
export const agentSlashCommands = (
  commands: ReadonlyArray<AgentCommand>,
  agent: string,
  skills: ReadonlyArray<Skill>,
): ReadonlyArray<SlashCommand> => {
  const taken = new Set([
    ...SLASH_COMMANDS.map(({ name }) => name),
    "btw",
    ...skills.flatMap(({ name, invocation }) => [name, invocation.replace(/^[/$]/, "")]),
  ])
  return commands
    .filter(({ name }) => !taken.has(name))
    .map(({ name, description, hint }) => ({
      name,
      title: hint,
      description,
      category: "agent",
      badge: agent,
      keywords: [agent],
      icon: SquareSlash,
      run: { kind: "prefix", prefix: `/${name} ` },
    }))
}

export const rankSlashCommands = (
  commands: ReadonlyArray<SlashCommand>,
  query: string,
): ReadonlyArray<SlashCommand> =>
  commands
    .flatMap((command) => {
      const score = Math.max(
        menuScore(command.name, [command.title, command.description, ...command.keywords], query),
        menuScore(command.title, [], query),
      )
      return score === 0 ? [] : [{ command, score }]
    })
    .sort((a, b) => b.score - a.score || a.command.name.localeCompare(b.command.name))
    .map(({ command }) => command)
