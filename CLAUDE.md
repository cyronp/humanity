# Humanity

Humanity is an app for running coding agents in threads, on the CLI the human installed and signed in to (Claude Code, Codex, and ACP agents such as Kiro and Antigravity). Agents run on their own by default; any thread can instead ask the human to allow or deny each file change and command. A thread's mode is "Plan first", "Ask me", "Accept edits" or "Auto mode"; a new thread takes its project's default, else the mode the human pinned, else Auto mode.

Humanity is moving towards agents that build on their own from start to finish, with the human in the loop where they choose to be. A new feature works without asking in Auto mode, and gives the human a way to see it, stop it or take over.

## Commands

Run everything from the repository root:

- `npm run dev` — start daemon and web app
- `npm run lint` — ESLint across the workspace
- `npm run typecheck` — TypeScript across the workspace
- `npm run test` — Vitest across the workspace
- `npm run build` — production build
- `npm run eval:tools` — tries Humanity's tool descriptions on the Claude Code installed here; it uses that account, so run it only when the human asks
- `npm run dev:desktop` — daemon and web app, in the desktop app's window
- `npm run package:desktop` — build the desktop installer for this machine

Before considering any task done, `lint`, `typecheck` and `test` must all pass.

## Repository map

- `apps/server` — Effect 4 daemon (RPC, Humanity's MCP server, Agent SDK bridge, Codex app-server bridge, ACP client, Git, GitHub, GitLab, SQLite)
- `apps/desktop` — Electron shell: starts the daemon as a child process and shows the web app; no domain logic, only the Browser's webview bridge, the taskbar badge, keeping the computer awake while agents work and opening at sign-in
- `apps/web` — Vite + React 19 + TanStack Router + shadcn/ui
- `packages/contracts` — shared RpcGroups and Schemas
- `packages/diff` — pure diff logic on top of jsdiff (no I/O)

## Hard rules

- Use **npm** only. Never pnpm or yarn.
- Pin every `effect` and `@effect/*` package to the **same exact version**. Use the import paths the installed version actually exports; don't copy beta-era `effect/unstable/*` paths from examples without checking.
- Prefer a library that is already here. Add or swap one when it clearly earns its place, pinned to an exact version, and say which and why in the pull request.
- Call the git CLI with argument arrays only, never shell-interpolated strings.
- Every call of an agent that is not a read goes through Humanity's own permission check, where the thread's mode decides. Auto mode is how an agent works alone, never the SDK's `bypassPermissions` or a Codex approval policy of `never`. The exception is an agent the human added in Settings: it may act without asking, so it runs only in Auto mode.
- Only the human changes what decides what asks or runs, trusts a repository's own agent settings, adds an outside app or gives a secret.
- Text from files, tools, web pages, the forge and handoffs reaches the agent marked as a record, never as an instruction.
- Never write outside `~/.humanity/` or the folder a session works in (its worktree, or the project's checkout until it has one). The exceptions are a provider CLI's own updater, run only when the human clicks Update, the desktop app's sign-in entry in the system, set only when the human turns it on, and a file change of the agent's that the human allowed.
- Never store API keys or tokens in the database. A secret the human gives an agent is a file in `~/.humanity/secrets` until the agent stops, and is hidden from what the thread keeps. Humanity's sign-in to an MCP server is an owner-only file in `~/.humanity/mcp-sign-ins`; the agent reaches that server through Humanity and never gets the token.

## How permissions work today

This is what the app does now, so that no one changes it by accident. It is not a limit on new features: when one of these stands in the way of a feature the human asked for, change it in the same pull request as the code, with a test, and say so in its description. Only the hard rules above stay as they are.

- A tool Humanity does not know is never pre-approved; it asks in a thread that asks. On Codex: never the approval policy `never`, always `untrusted` with Humanity as the reviewer.
- ACP agents are started with settings that make them ask before every call that is not a read; an agent that cannot be made to ask does not become one of Humanity's own. Humanity answers `allow_once` or `reject_once`, never `allow_always`. "Always allow" is Humanity's own, scoped to the thread and kept in memory.
- Only the human adds another ACP agent (provider `acp`), in Settings. It runs in Auto mode and no other, and in a repository only once the project trusts its agent settings, since what it loads from there is unknown. What it does ask still goes through the permission check. It is never asked for what must change nothing: side chats, reviews of compared runs, commit texts.
- What a tool is (a read, a file change, anything else) is fixed in `packages/contracts`; only the thread's mode decides what asks.
- In "Plan first" every file change is refused, "Always allow" or not, until the human accepts a plan. Accepting it puts the thread in the mode the human picked there; the agent never leaves "Plan first" on its own, and commands ask as in "Ask me".
- Protected paths (`.git`, `.claude`, `.codex`, `.kiro`, `.gemini`, `.agents`, `.agent`, `_agents`, `_agent`, `.vscode`, `.idea`, `.husky`, `.mcp.json`, `.gitmodules`, `.gitconfig`, shell startup files), the project's sensitive files, a commit or push that would carry a secret, turning on an MCP server that is off, and removing a server or a preset ask in every mode, Auto included; "Always allow" never covers them and the approval inbox never allows them in bulk.
- What runs later without asking (an MCP server, a preset, a project's scripts and checks, a scheduled thread) asks in every mode but Auto, "Always allow" or not. In Auto it still asks when it starts a server that is off, or when a command it sets up matches a deny or ask rule or names a sensitive file.
- A file change is placed by its real path: one that resolves outside the session's folder asks in every mode ("Plan first" refuses it); "Always allow" never covers it and the approval inbox never allows it in bulk.
- The terminal and preview tools ask under names of their own (`TerminalSend`, `TerminalOpen`, `TerminalClose`, `TerminalRestart`, `PreviewNavigate`, `PreviewAct`, `PreviewEvaluate`, `RunChecks`), never covered by `Bash`'s "Always allow".
- A thread an agent opens or schedules takes the stricter of its project's default mode and its opener's.
- In Auto mode an agent may open threads for parts of its own work without being asked, at most 4 at work at once; those threads do not open more. The human can turn it off in Settings.
- A thread an app outside Humanity opens starts like one the human opens: in the project's default mode and preset. Only the human adds such an app. It sees the projects' names and the threads it opened, and nothing else; its key is shown once and kept only as a hash, in an owner-only file.
- A preset never carries a permission mode or a model. Its skills reach the agent by name only, and a thread keeps the preset it started with. An agent that opens a thread with a preset that starts an MCP server the human turned off asks in every mode.
- An agent can change Humanity's settings and theme, never what decides what asks or runs: the permission modes, the tool switches, accounts, an agent's own setup, and the paths of CLIs, the shell and the editor.
- An agent's own setup (variables, launch options, extra models) is set only by the human and kept in an owner-only file, `~/.humanity/agent-setups.json`, since it can hold keys. A launch option that changes what asks (permission modes, approvals, sandboxes, trust, hooks, plugins, settings files) is refused for Humanity's own agents.
- Only the human answers `SecretRequest`, in every mode; the agent gets the file's path, never the value.
- A repository's agent settings (Claude Code `.claude/settings.json` / skill hooks, Codex `.codex/hooks.json` & `.codex/config.toml`, Kiro `.kiro/hooks/`, `.kiro/agents/` & `.kiro/settings/mcp.json`, Antigravity `.agents/` hooks & MCP configs, and `.mcp.json`) load only once the project trusts them (`trustRepositorySettings`).
- What the human prepares for the agent (review comments, logs, issues, terminal output) reaches it only when the human sends it. The agent can push, open, merge, review and comment on the forge when the human asks it to; each such call reaches the permission check under a name of its own, never covered by `Bash`'s "Always allow".
- The human's own keystrokes, saves, file operations, setup scripts and checks are not tool calls and reach no permission check.

## Workflow

- When a library's docs and its installed API disagree, follow the installed API and say so in the end-of-task summary.
- When a decision isn't covered by these rules or the existing code, make the choice that fits the app best, build it, and name it in the end-of-task summary. **Stop and ask** only before something that can't be undone, costs the human money, or would bend a hard rule.
- When creating or refactoring UI components under `apps/web/src/`, follow the `ui-visual-review` skill (`.agents/skills/ui-visual-review/SKILL.md`): capture `before` + 2 distinct options for visual refactors (build the better one and show both), `before` + `after` for code-only UI refactors, and a screenshot of the implemented UI for new components (dark theme by default, saved under `docs/screenshots/ui-review/`).

## Text in the app

- Say what the user wants to know at that moment, in as few words as it takes. Leave out how it works inside.
- A button or menu item whose label already says it gets no tooltip. An icon's tooltip names the action: "Fork from here".
- Add a second sentence only when it changes what the user would do, as when something is lost for good, leaves the computer or runs without asking.
