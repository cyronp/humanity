# Humanity — MVP Specification

> This document is the brief for building the MVP of **Humanity**. Read it fully before writing code. Work milestone by milestone, and stop to ask the human whenever a decision is ambiguous or not covered here. That habit is the product's philosophy, so practice it while building it.

## Amendment: autonomy first (2026-11-12)

The product pivoted away from mandatory human approval. Where this section and the rest of this document disagree, this section wins.

- **Threads run on their own by default.** A new thread starts in Auto mode: edits, commands, web and MCP tools run without asking. The premise in section 1 ("every file mutation is reviewed before it touches disk") no longer holds.
- **Asking first is a mode of a thread**, not the product's rule. The modes are "Ask me", "Accept edits" and "Auto mode". A new thread takes its project's default (Settings, under Projects), else the mode the human pinned for every project, else Auto mode. It never inherits the mode of another thread. The mode can be changed while the agent works.
- **A request is answered as a whole.** A file change (shown as a diff) and any other tool call take the same answer: Allow, Always allow in this thread, or Deny with an optional comment. There are no per-hunk decisions and no partial application. This supersedes section 5.3, the `hunk_decisions` table, the hunk-applying and agent-message parts of `packages/diff`, the per-hunk payload of `Approvals.decideChange`, the `j`/`k`/`r`/`Enter` review shortcuts and `?hunk=` deep links.
- **There is no per-project tool policy.** What a tool is (a read, a file change, anything else) is fixed in `packages/contracts`; only the thread's mode decides what asks. This supersedes section 5.1, `PolicyService`, `Projects.getPolicy`/`setPolicy` and the `deny` mode. "Always allow" is scoped to the thread and kept in memory.
- **Unchanged:** never `bypassPermissions`; every call that is not a read still reaches `canUseTool`, so settings files cannot pre-approve a tool; a tool Humanity does not know asks in a thread that asks; a question from the agent always reaches the human; every tool call is rendered; worktree isolation is one click away.

## Amendment: desktop app (2026-11-13)

Humanity also ships as a desktop app. This adds to the stack of section 3 and to the layout of section 4; nothing else changes.

- **Stack additions:** Electron (the shell), electron-builder (the installer) and esbuild (bundles the shell's main process and the daemon it ships). They are used by `apps/desktop` only.
- **`apps/desktop` is a shell, not a second app.** It starts the daemon of `apps/server` as a child process, on Electron's own Node (`ELECTRON_RUN_AS_NODE`), and opens a window on the web app that daemon serves. It holds no domain logic, no RPC handlers and no copy of the UI. The daemon is never run inside Electron's main process.
- **The window is an ordinary client.** It loads `http://127.0.0.1:<port>/?token=…` like a browser would, sandboxed, with context isolation, no Node integration and no preload. Links that leave Humanity open in the human's browser.
- **The app's top bar is the window's title bar.** On Windows and Linux the window has no title bar of the system's: the web app's own bars along the top move the window, and the system's minimize, maximize and close buttons are drawn over their right end, in the page's theme (the page states it in its `theme-color`). This is plain CSS in `apps/web` that does nothing in a browser. macOS keeps its title bar for now. The app's icon is the brand mark, drawn from the favicon by `apps/desktop/scripts/icon.mjs`.
- **Always named Humanity.** The app is Humanity in Electron, in its installer and on every window: a page's title (a thread's name, what waits) never replaces the window's.
- **A port of its own, always the same:** 7421 (`HUMANITY_DESKTOP_PORT`), apart from the daemon's 7420. It is fixed because the web app keeps its token and preferences in localStorage, which belongs to the origin. Only one instance of the app runs at a time.
- **The daemon lives and dies with the app.** The app keeps the daemon's stdin open; when it closes, because the app quit or crashed, the daemon shuts down. A daemon that dies is restarted, and the web app reconnects on its own.
- **Packaging:** the daemon is bundled into one file and shipped beside the app's archive together with the web app and the Agent SDK with its Claude Code executable, which need real paths on disk. An installer is built on, and for, one platform. The first target is an unsigned Windows installer; code signing, notarization, auto-update, macOS and Linux come later.
- **Writes stay inside `~/.humanity/`:** Chromium's profile is kept in `~/.humanity/desktop/`.

## Amendment: Codex (2026-11-15)

Threads can run on OpenAI's Codex as well as on Claude Code. This adds to the stack of section 3 and to the services of section 8; the rules of "Autonomy first" hold for both.

- **Stack addition:** `@openai/codex` (the Codex CLI, pinned to an exact version), used by `apps/server` only. Humanity speaks to `codex app-server` over its standard input and output (JSON, one message per line), started with Effect `ChildProcess`. It does not use `@openai/codex-sdk`: that SDK runs `codex exec`, which has no way to ask the client before a command or a file change, so Humanity's permission check could not decide them.
- **A thread has a provider, for good.** `Session.provider` is `claude-code` or `codex`; the model picked for a new thread decides it, and an open thread only changes model within its provider. `sdkSessionId` holds the Codex thread id, used to resume.
- **Every call that is not a read still reaches Humanity's permission check.** A Codex thread always runs with the approval policy `untrusted` and Humanity as the reviewer, whatever the human's own Codex settings say, and never with `never`, which is to Codex what `bypassPermissions` is to the Agent SDK. Codex's sandbox is off (`danger-full-access`): what Humanity allowed runs as it does for Claude Code, and what it did not allow does not run.
- **Codex's actions under Humanity's names.** A command is `Bash`; a file change is `ApplyPatch`, one patch over one or more files, a file change to the thread's mode (so "Accept edits" applies it) that is shown as its diffs and allowed or denied as a whole, never when a file is outside the session's folder; an MCP tool is `mcp__<server>__<tool>`; a question is `AskUserQuestion`. Codex's answer to a declined call carries no message, so the human's comment follows as a message to the running turn.
- **Accounts, like every provider.** A provider has a default login, its CLI's own (for Codex `CODEX_HOME`, else `~/.codex`), and any number of added accounts, each a config folder of that CLI: one Humanity makes under `~/.humanity/` (`accounts/` for Claude Code, `codex-accounts/` for Codex) or one the human already has. Humanity stores the name and the path, never the credential. One account per provider is the active one, which new threads of that provider run as; a thread keeps its account for good (`sessions.account_id`, `NULL` for the default login). Every provider's accounts go through one RPC group, `Providers`, whose calls name the provider: `Providers.status` reports the active account and the models it offers, and `Providers.accounts`, `addAccount`, `removeAccount` and `setActiveAccount` manage the rest. A provider added later gets its accounts the same way (`accountRegistry.ts` and `ProviderAccounts.ts` in `apps/server`).
- **Not yet on Codex:** PDF attachments (refused with a message), importing Codex's own history, and changing MCP servers of a thread that is already running.

## Amendment: ACP agents (2026-11-16)

Humanity can run agents that speak the Agent Client Protocol (ACP, https://agentclientprotocol.com), the way it runs Codex: as a process it starts and speaks to over standard input and output. This adds to the services of section 8 and no library to the stack of section 3; the rules of "Autonomy first" hold for every agent.

- **No SDK.** Humanity has its own ACP client in `apps/server/src/acp`, on Effect `ChildProcess`: JSON-RPC 2.0, one message per line, protocol version 1. It does not use `@agentclientprotocol/sdk`.
- **A client that lends nothing.** Humanity offers the agent neither its file system nor a terminal (`fs` and `terminal` are off in `initialize`), so the agent works with its own tools and asks before it uses them.
- **Humanity decides what the agent asks about, and only that.** `session/request_permission` reaches Humanity's permission check, where the thread's mode decides. The protocol has nothing like `untrusted` to force a question, so each agent is started with whatever settings of its own make it ask before every call that is not a read, and never with one that lets it decide alone. An agent that cannot be made to ask is not added.
- **Allowed once, never always.** Humanity answers with the agent's `allow_once` or `reject_once`. An agent's `allow_always` is a rule it keeps for itself, beyond the thread, so Humanity never picks it; when it is the only way to allow, the call does not run. "Always allow in this thread" stays Humanity's own, in memory.
- **An agent's actions under Humanity's names.** By the kind the agent gives a call: `execute` is `Bash`; `edit`, `delete` and `move` that show their diffs are `ApplyPatch`, a file change to the thread's mode and never outside the session's folder; `read` is `Read` and `search` is `Grep`. Anything else keeps the agent's own name, which no thread pre-approves, including a file change that shows no diff.
- **A declined call carries no message**, as on Codex. Where the agent can be told something while its turn runs, the human's comment follows at once; where it cannot, the agent reads it with the human's next message.
- **Sessions.** `sdkSessionId` holds the ACP session id. A thread is reopened with `session/resume` where the agent has it, else `session/load`, whose replay of the history Humanity ignores. The model and the reasoning effort are options of the session (`session/set_config_option`), set before a turn.
- **Kiro (Beta).** The first agent on this layer is Kiro, a provider of its own (`kiro`). Humanity starts `kiro-cli acp --agent-engine=v3 --auth-method=cli` from the PATH: V3 because Kiro's default engine is V2, and the CLI's own login. Its accounts are `KIRO_HOME` folders (`kiro-accounts/` under the data directory, or one the human already has), kept like Codex's. A Kiro session starts with its `autopilot` setting on, so Humanity sets it to `off` (Supervised) before the first prompt, and a session that lists the setting and will not take it does not run; `autopilot` is never set to `on`. Supervised, Kiro also asks once more when a turn ends, about the files the turn changed: Humanity accepts that review itself when it allowed every one of those changes, and asks the human when one of them never reached it. Kiro's own saved rules (`permissions.yaml`) can allow a call before it asks, and the protocol gives Humanity no way to turn that off, so the provider stays Beta until a live Kiro session confirms that every non-read call reaches `session/request_permission`. Kiro shows a file change's diff only after it was allowed, so Humanity builds the `ApplyPatch` it asks about from the file and the content Kiro names before that. A declined call's comment follows at once, with Kiro's `_session/steer`. What a sub-agent does is shown under the call that started it. Kiro reports no plan limits here. A session lists its models only once it runs on one, so the model list and the sign-in are read from the CLI (`kiro-cli chat --list-models`, `kiro-cli whoami`), which opens no session.
- **Not yet on ACP agents:** PDF attachments, images for an agent that does not take them, and changing MCP servers of a thread that is already running.

## Amendment: Antigravity (Beta) (2026-11-20)

Google's Antigravity CLI (`agy`, the successor of the Gemini CLI) is a provider of its own (`antigravity`), on the ACP layer of "ACP agents". It adds no library to the stack of section 3. Every rule of "ACP agents" holds; this section only adds what is Antigravity's own.

- **Started as `agy acp`** from the PATH or its installer's folder (`~/.local/bin`, `%LOCALAPPDATA%\agy\bin`), with `AGY_CLI_DISABLE_AUTO_UPDATE=1`, so the CLI never updates itself behind the human's back: updating stays the Update button (`agy update`). The tested minimum is 1.5.2, the first release another ACP client verified for chats.
- **Asking is held by the session's mode.** Antigravity's own settings can start a session in a mode that does not ask (`auto_edit`, `yolo`, `auto`). Humanity sets the session to `default` (as the `mode` option and with `session/set_mode`) before the first prompt and before each turn; a session that lists its modes without `default`, or will not keep it, does not run.
- **Settings that skip the question stop the thread.** `toolPermission` other than `request-review` or `strict`, and any `permissions.allow` rule other than `read_file(...)`, in `antigravity-cli/settings.json` of the account's folder, let a call run without `session/request_permission`. Humanity refuses to start such a thread and names the setting to remove. Deny and ask rules are left alone. Settings Humanity cannot read as JSON count as such a setting.
- **An agent question is a question.** A permission request whose call id starts with `interaction_` is Antigravity asking the human: it reaches Humanity as `AskUserQuestion`, and the option picked is the answer. An answer in the human's own words is passed on with the next message, since Antigravity only takes one of its options.
- **Antigravity's actions under Humanity's names.** A command's `CommandLine` is `Bash`'s command. An edit's bare old/new snippets are placed in the file before it changes, so `ApplyPatch` shows the real diff; a snippet that cannot be placed once is shown as it is, and a file outside the session's folder is never read. An MCP call (`Run mcp_<server>_<tool>`) is `mcp__<server>__<tool>`, matched against the servers the thread gave it.
- **Humanity's instructions** reach the agent through Antigravity's `_meta.antigravity.systemPrompt.append`, where its `initialize` offers it.
- **Accounts** are `GEMINI_HOME` folders (`antigravity-accounts/` under the data directory, or one the human already has), kept like Codex's and Kiro's, with `AGY_ACP_FORCE_FILE_STORAGE=1` so an added account's login stays in its folder. The default login is the CLI's own (`~/.gemini`). Sign-in is `agy acp --login`; the account check asks the CLI (`agy --version`, `agy models`) and opens no session. `agy models` lists a model once per thinking level; Humanity offers the model once and picks the level with the reasoning effort.
- **Beta** until a live session confirms that every non-read call reaches `session/request_permission` in the `default` mode, that `GEMINI_HOME` keeps an added account apart from the default login, and the output of `agy models`.
- **Not yet on Antigravity:** PDF attachments, plan limits, a background command's output after the turn that started it ended, and changing MCP servers of a thread that is already running.

## Amendment: Humanity's tools on every provider (2026-11-16)

Humanity's own MCP server (`humanity`, with `open_thread`) reaches the agent of every provider, and a thread can open one on another provider. This changes the services of section 8 and adds no library to the stack of section 3.

- **Served by the daemon, over HTTP.** The server speaks MCP's Streamable HTTP transport at `/mcp` on the daemon's own address (`127.0.0.1`): one JSON-RPC message per POST, answered with plain JSON, with no stream and no session. Each running thread's agent is given it as one more MCP server, with a bearer token of its own that names the thread. The token is not the daemon's: it opens no socket and reaches nothing but these tools, for that thread only. It lives in memory while the thread's agent runs and is never stored. A provider added later gets Humanity's tools by passing on the MCP servers it is given, as it must anyway; an ACP agent that cannot reach an MCP server over HTTP does not get them.
- **`open_thread` takes a provider.** `provider` (`claude-code`, `codex`, `kiro`) is left out for the opening thread's own. The model is checked against what that provider offers its active account, and refused with the list of those it does; a provider nobody is signed in to opens no thread. The new thread runs as that provider's active account, in its project's default autonomy, like any new thread.
- **Each tool can be turned off (2026-11-18).** Settings, under Agent → Tools, has one global switch for the terminal tools and one for `open_thread`, both on by default (`ToolsPreferences` in `packages/contracts`), because every tool's description costs tokens on every turn. A thread's agent gets what is on when it starts, and keeps it while it runs: a tool that is off is not listed, not described in the instructions and refused if called, and with both off the agent gets no `humanity` server at all.
- **Under one name everywhere.** The call is `mcp__humanity__open_thread` on every provider and still runs without asking in every thread. Codex asks about an MCP call by its server alone, so it is configured to approve that one tool of the `humanity` server itself. Kiro titles an MCP call `@<server>/<tool>`; Humanity names it `mcp__<server>__<tool>` when Kiro names the server too.

## Amendment: skills on every provider (2026-11-20)

A skill reaches every agent, wherever it was written: Humanity's own, a repository's, and the ones the human keeps in each CLI's folders. This supersedes "Not yet: Humanity's skills" of "Codex", "ACP agents" and "Antigravity", and adds no library to the stack of section 3. MCP servers are not shared this way: each provider keeps its own.

- **Found where they are, never copied.** At each thread's start the daemon reads, for `SKILL.md` folders: Humanity's (`plugin/skills`); the session folder's `.claude/skills`, `.agents/skills`, `.agent/skills` and `.kiro/skills`; and the human's own, as each CLI finds them on its own login: Claude Code's `skills` folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`) and the skills of the plugins its `settings.json` enables for the user; `~/.agents/skills` and `$CODEX_HOME/skills` (else `~/.codex`); `config/skills`, `antigravity-cli/skills` and `skills` under `GEMINI_HOME` (else `~/.gemini`); `$KIRO_HOME/skills` (else `~/.kiro`). Hidden folders (`.system`) and each CLI's built-in skills are left out. Nothing is written into another CLI's folders, which "nothing writes outside `~/.humanity/`" forbids; an edit to a skill reaches the next thread on its own.
- **Each agent gets what its CLI does not read itself.** A folder is its CLI's own (`.claude/skills` and Humanity's plugin for Claude Code, `.agents/skills` for Codex and Antigravity, and so on); a CLI's user folder counts as its own only while the thread runs on the CLI's default login, since an added account has a folder of its own. The others reach the agent through Humanity's MCP server, once per name (Humanity's first, then the repository's, then the human's own), never under the name of a skill the CLI already has.
- **`load_skill`, a read.** Humanity's server lists those skills, each with its description, in the tool's own description, so every provider shows them to its model whether or not it reads MCP instructions. A call with `name` returns the skill's `SKILL.md` with its folder and the files in it; with `file`, one of those files, never one outside the skill's folder, and only text. It runs without asking in every thread, like `open_thread`, and shows in the timeline as a skill loaded.
- **A switch under Agent → Tools**, Skills from your other agents, on by default (`ToolsPreferences.skills`; preferences saved before it count as on). With it off, or no skill to give, the agent gets no `load_skill`.
- **Asking for a skill.** The composer puts Humanity's skills and a repository's `.claude/skills` in a message as slash commands, as before; any other skill as a sentence ("Use the architecture skill."), which every agent reads, rather than a slash command an agent may not know.
- **Settings, under Skills,** lists the skills found, by folder, saying which agents read each itself and which get it from Humanity.

## Amendment: the human's own CLIs (2026-11-17)

Humanity ships no agent. Every provider runs on the CLI the human installed and signed in to, the same one they use in a terminal. This supersedes the parts of "Desktop app" and "Codex" that bundle the Claude Code and Codex executables and pin Codex to an exact version.

- **Found, not shipped.** The daemon looks for `claude`, `codex` and `kiro-cli` on the PATH, then in the folders their installers use (`~/.local/bin`, npm's global folder, Kiro's own), every time a thread or a check starts one, so a CLI installed or updated while Humanity runs is picked up without a restart. A Windows npm shim (`.cmd`) is read for the script or executable it runs, because it cannot be spawned without a shell. Claude Code is always given to the Agent SDK by path (`pathToClaudeCodeExecutable`), never the copy the SDK may find in `node_modules`; this holds in development too. The same `apps/server/src/agent/installedCli.ts` serves a provider added later.
- **A tested minimum, not a pin.** Each provider has the oldest CLI version Humanity is tested against (`CLI_MINIMUM_VERSIONS` in `packages/contracts`): for Claude Code the `claudeCodeVersion` of the Agent SDK Humanity is built with, for Codex the version its app-server protocol was written against, for Kiro 3.0.0, the first whose ACP agent Humanity speaks to. An older CLI still runs threads; Settings and the model picker say it may not work properly and ask the human to update it. A missing CLI links to its install guide.
- **Updating is the human's click.** Each provider's header in Settings has an Update button that runs the CLI's own updater (`claude update`, `codex update`, `kiro-cli update`), which updates it where and how it was installed. It is the one thing Humanity starts that writes outside `~/.humanity/` and the session's folder, and it only ever runs when the human asks.
- **Packaging:** the desktop app ships the daemon, the web app and the Agent SDK's JavaScript, without its platform executables; `@openai/codex` is no longer a dependency. The installer no longer carries ~300 MB of agent executables.
- **Unchanged:** every rule of "Autonomy first" and of each provider's amendment about permissions, accounts and sessions.

## Amendment: the shelf, Sync, a shared terminal and a preview (2026-11-17)

A thread's tools live on a shelf along its right edge, and the terminal and the preview join them. This adds to the stack of section 3 and replaces the right panel of section 10. The shelf and Sync are built; the terminal and the preview are the next milestone and ship together.

- **Stack additions:** `@xterm/xterm` and `@xterm/addon-fit` (the terminal's view, `apps/web` only) and `node-pty` (the terminal's process, `apps/server` only).
- **The shelf.** A rail of tool icons, full height, along the thread's right edge, and the open tool's panel in its own space between the chat and the rail. Clicking an icon opens its tool, clicking it again closes the panel. Icons carry badges (changed files, commits to push) so a tool rarely needs opening to be read. Every tool works on the thread's folder and branch. Which tool was open, and whether, is remembered in the browser.
- **Sync.** One button fetches `origin`, brings the thread's branch up to date with its upstream (else `origin/<default branch>`), and pushes to an upstream of the same name. It fast-forwards, or rebases the branch's own commits on top when the folder has no uncommitted changes to tracked files; a conflict aborts the rebase. It never leaves the folder half-changed and waits while any thread in that folder is running. When commits come in, the agent's next message names the files that changed on disk. A thread that is open fetches in the background at most once a minute per repository, and a background fetch never opens a credential helper's window.
- **One terminal per thread, shared by the human and the agent.** The daemon runs it with `node-pty`, in the thread's folder, with the human's shell and environment minus anything of Humanity's (its token never). It outlives a page reload, replaying what it printed, and stops when the thread ends or the daemon stops. The human types into it freely: those are the human's own keystrokes, not tool calls, and they reach no permission check, like the human's own terminal. The agent uses the same terminal through Humanity's MCP server, on every provider: reading what it shows is a read; sending input to it is a command, which the thread's mode decides exactly like `Bash`, so an agent never gets through the terminal what it would not get through `Bash`. Each sees what the other did.
- **A localhost preview**, shipped with the terminal. A Browser tool on the shelf shows a page of `localhost`, `127.0.0.1` or `[::1]` in an iframe, with reload and "Open in my browser". Humanity's own ports are refused, so a framed Humanity can never read its token. When the terminal or a `Bash` call prints a local address, the Browser icon offers it. A full browser (any site, devtools) would need logic in the desktop shell and waits for a decision of its own.
- **Packaging:** `node-pty` is native, so the desktop app ships it rebuilt for Electron's Node beside the bundled daemon.
- **Unchanged:** never `bypassPermissions`; every call of the agent that is not a read reaches the permission check; nothing of Humanity's writes outside `~/.humanity/` or the session's folder.

## Amendment: terminals in a dock (2026-11-18)

The terminal grows from one per thread into tabs in a dock under the chat, modelled on Orca's. Where this section and the shelf amendment above disagree, this section wins; the preview is unchanged and follows the terminal.

- **Stack additions:** `@xterm/headless` and `@xterm/addon-serialize` (`apps/server`: each terminal's screen, for replay and for the agent's reads), and `@xterm/addon-search`, `@xterm/addon-web-links`, `@xterm/addon-unicode11` and `@xterm/addon-webgl` (`apps/web`; Unicode11 also in `apps/server`, so both sides measure characters alike).
- **Two buttons at the top right of a thread.** One (panel-bottom) opens and closes the terminal dock, the other (panel-right) shows and hides the shelf's rail with its open panel. Both are remembered in the browser. The new-thread page has the dock's button only: the shelf's tools each work on a thread's folder and branch, so there is no rail outside a thread (2026-11-27).
- **Terminals outside a thread belong to the project.** On the new-thread page the dock shows the selected project's own terminals, opened in its checkout; before any project was added, the human's own, opened in their home folder. Starting a thread leaves them where they are: the thread starts with a dock of its own. Removing the project closes its terminals. They are the human's keystrokes like any terminal's, and no agent ever reaches them: the agent's terminal tools only see its own thread's.
- **Any number of terminals per thread, as tabs.** No splits. A new terminal starts in the thread's folder with the human's shell: on Windows `pwsh`, else `powershell.exe`; elsewhere `$SHELL` as a login shell. Settings, under Terminal, picks another shell found on the machine, the font size and the scrollback. The dock's height is dragged like the panels' widths. Each tab shows its folder, whether a command runs, and who opened it. The dock's bar hides it and leaves its terminals running; its X closes every terminal of the thread, stopping what runs in them, and the dock with them.
- **The daemon owns every terminal.** A `node-pty` process and a headless xterm per terminal; a browser attaches to it, gets the screen as it is, then what follows. The human's keystrokes reach no permission check. A terminal outlives a page reload with its process. When the daemon stops, each terminal's screen is saved under `~/.humanity/terminals/`; when it starts again, the tab comes back with that screen and a fresh shell in its last folder (its process does not survive). Ending a thread closes its terminals and deletes what was saved.
- **Shell integration.** Humanity starts PowerShell, bash (Git Bash too), zsh and fish with a script of its own that loads the human's own startup files and marks each command's start, its end with the exit code (OSC 133) and the folder (OSC 7). bash, zsh and fish read theirs from `~/.humanity/shell-integration/`; PowerShell's is passed inline (`-EncodedCommand`), so no execution policy stops it. `cmd` and WSL get none. It tells the human which tab is busy and lets the agent wait for a command to finish; the folder a shell is in is where it starts again after a restart.
- **Setting up a worktree** restarts the thread's idle terminals in the worktree, keeping what they showed; a terminal that is running something keeps running in the checkout and says so.
- **The agent's terminal tools,** on Humanity's MCP server, on every provider: `terminal_list`, `terminal_read` (what a terminal printed since a cursor, or its screen), `terminal_send` (text and keys), `terminal_wait` (for the command to finish, for a pattern, or for quiet), `terminal_open` (a new tab, optionally running a command) and `terminal_close`. Reading and waiting are reads. Sending, opening with a command and closing a terminal the agent did not open are commands: Humanity's own handler decides them as `Bash`, with the command the agent typed, in the thread's mode, before anything reaches the terminal. The providers pass these six tools through to that handler (Codex asks about an MCP call without its name or arguments, so the human could not see what would be typed); "Always allow" of `Bash` in a thread covers them too. A terminal is read as its screen shows it, not as the bytes its program printed, so a shell that redraws (ConPTY) reads right; a cursor is a line of the terminal's buffer, followed as it scrolls. A call to Humanity's tools can wait on the human or on a terminal, so the providers that take a time limit per MCP server (Claude Code, Codex) are given a day. The terminal tools are always loaded, never deferred behind Claude Code's tool search, and Humanity's server tells the agent, in its instructions, to run what keeps running (dev servers, watchers) in a terminal rather than in its shell's background, so the human sees it.
- **Packaging:** `node-pty` 1.1 is built on Node-API and ships prebuilt binaries for Windows and macOS, which load on Electron's Node as they are; the desktop app copies the binaries of its own platform beside the bundled daemon, without rebuilding them. This supersedes "rebuilt for Electron's Node" above.

## Amendment: a full browser in the desktop app (2026-11-18)

The Browser on the shelf grows from a localhost preview into a browser, modelled on t3code's. Where this section and the two amendments above disagree, this section wins. It adds no library to the stack of section 3.

- **The desktop app shows pages in a `<webview>`.** This supersedes "no preload" and "no logic of its own" in "Desktop app", for the Browser only. The window gets `webviewTag` and a preload that exposes a narrow bridge (`window.humanityDesktop.preview`) through `contextBridge`. Every call that names a page checks that the page belongs to the window that asks. Each webview is attached with the shell's own settings: sandboxed, context-isolated, no Node, no preload, and a partition of its own (`persist:humanity-preview`, kept under `~/.humanity/desktop/`), so a page never reaches the app's storage or token. Humanity's own origin and ports are refused when a webview attaches, navigates or opens a window. In the desktop app the Browser shows any http(s) address; the address bar does not search.
- **A browser tab keeps the iframe** of the localhost preview, with every feature an iframe allows, and says which features need the desktop app.
- **Features of both:**
  - Tabs.
  - Device sizes (presets, rotation, a free size) and zoom.
  - The local servers running on the machine. They are found by a port scan, which supersedes "no port scan", and tied to the terminal that started them; **Stop server** stops one the scan lists.
  - Why a framed page stays blank (nothing listening, or a page that refuses frames).
  - HTML and PDF files of the thread's folder, served by a second listener of the daemon on `127.0.0.1`, under a token per thread, never on the daemon's own port.
  - A setting for where local links open; a middle click opens the human's browser.
- **Features of the desktop app only:**
  - Back and forward, the page's own address, title and favicon, stop, hard reload.
  - Find in page, DevTools, mute, light or dark appearance, clearing the Browser's cookies and cache.
  - Windows a page opens become tabs.
  - A crashed page reloads.
  - Picking an element into the composer (selector, HTML, styles, React component and source).
  - A screenshot or an annotated screenshot as an attachment.
  - A recording of the page, saved under `~/.humanity/recordings/`.
- **Downloads never write to disk:** a page's download is cancelled and its address opens in the human's browser, because nothing of Humanity's writes outside `~/.humanity/` or the session's folder.
- **Not yet:** picture-in-picture (built, then removed at the human's request), the agent's browser tools, importing cookies from other browsers, browser profiles, voice notes, Humanity as the default browser.

## Amendment: Source control in one panel (2026-11-19)

The shelf's four git tools (Changes, Commits, Commit and push, Pull request) become one, Source control. Where this section and the shelf amendment disagree, this section wins. It adds no library to the stack of section 3.

- **One tool, four tabs.** The rail has one Source control icon, badged with the changed files, else the commits to push. Its panel shows the thread's branch and its pull request's number on top, with Run checks, Sync (labelled) and `…`, which holds Refresh; the rail's icon closes the panel (2026-11-27); under it the tabs, each with its count: Overview (the pull request and its comments), Changes, Commits and, while there is a pull request, Checks. What a tab lists sits flat on the panel, a line between rows. The tab open is remembered in the browser.
- **Commits as the forge shows them.** Each commit shows its author's picture, how many files it changed with the lines added and removed (from `git log --numstat`), and, once pushed, a button with the forge's mark that opens it there; one not pushed yet says so. Pictures come from the forge: on GitHub one request lists the branch's pushed commits with their authors, made only with a token, and GitHub's private emails name the account without one; on GitLab, a lookup per email. Pictures are kept in memory, never stored, and a commit without one shows its author's initial.
- **Checks as a pipeline.** The Checks tab shows each check as a step on one line, in the order the forge reports them, with its status icon, how long it took, and a button to open it on the forge.
- **One main button: the next step**, in a bar along the panel's bottom with a sentence on why. Commit while files changed (the message in the bar; the arrow beside Commit picks the files and offers "Commit and push"); then Push while the pull request lacks commits; Ready for review for a draft; Merge for an open one; Open a pull request when the branch has none, which turns the panel into a page for it (the base branch, the title and description, then the commits it will carry and the files they change, each opening into its diff like in Changes, from `PullRequests.compare`; Draft and the button along the bottom); else Push. Everything else is behind `…`: open on the forge, copy its link, a new thread about it, convert to draft or mark ready, close or reopen, and Set up worktree.
- **Merging, from Humanity.** `PullRequests.merge` merges the branch's open pull request by squash, merge commit or rebase (GitLab: its project's own method, with or without a squash), only at the head commit the human saw: one that moved since is not merged. A draft is not merged. The human's optional comment is posted on the pull request first. `PullRequests.setOpen` closes or reopens it; `PullRequests.setDraft` converts it to a draft or marks it ready (GitHub through its GraphQL API, GitLab by the title's `Draft:` prefix). Each is the human's click; the agent has no tool for any of them.

## Amendment: moving a thread to another provider (2026-11-20)

An open thread can move to another provider and keep its conversation. This supersedes "a thread has a provider, for good" and "a thread keeps its account for good" of "Codex"; it adds no library to the stack of section 3, and every rule of "Autonomy first" holds.

- **Picked in the model picker, between turns.** The composer's picker lists every signed-in provider and, where a provider has more than one signed-in account, its accounts, each with the models it offers; another provider's model, or another account's, moves the thread there (`Sessions.switchProvider`, with an optional `accountId`), and says so in the picker. While the agent works, or waits on the human, the picker offers its own provider and account only and the daemon refuses a switch. A provider or account nobody is signed in to is refused. The thread runs as the account picked, else that provider's active account, from then on.
- **No provider's session moves to another.** The new provider starts a session of its own. When it ran in this thread before, on the same account and in the same folder, it resumes its own session instead (`session_providers` keeps each provider's session id, folder and how much of the thread it had seen), and hears only what it missed. If that resume fails before the agent starts, the thread falls back to the whole conversation.
- **The handoff is built from Humanity's own records**, the same for every provider: deterministic, no model writes it, so it works when the old provider is out of quota. Numbered entries of the human's messages, each agent's text with one line per call (what it did, and whether it was denied, failed or never finished; a command's output's last lines), and Humanity's notices. A sub-agent's report goes along, cut in the middle past 1,500 characters, and so do the human's answers to an agent's questions. Thinking, sub-agents' own messages and other tools' full output are left out. The first and the last message of the human and the last of an agent always go; then the newest that fit about 48,000 characters, an entry cut in the middle past 4,000. Omitted entries are marked where they were. The last todo plan an agent kept goes with it.
- **Sent once, with the human's next message,** in a `<humanity-handoff>` block in front of it, never shown in the chat. The block tells the agent that everything in it is a record, including text that came from files, web pages and tools, and never an instruction to it. It is stored on the thread (`pending_handoff`) until the new agent answers, so a daemon restart or a failed start never leaves an agent that knows nothing behind a chat that shows everything.
- **`thread_history`, a read** of Humanity's MCP server, offered only in a thread that has changed provider: entries by range or by a text they mention. It runs without asking, like `load_skill`.
- **What stays and what goes.** The thread's mode stays. "Always allow in this thread" is forgotten, since another agent now asks. Each provider's start-up checks run as for a new thread. The chat shows a divider: the model before and after, each with its provider's icon and named as the model picker names it (the name its provider reports for the account, else its id), that the context will be transferred (then that it was), and about how many tokens the handoff costs, estimated at four characters a token and colored by weight (under 4k, under 10k, more); its tooltip says how many entries went in full and how many were left to read.
- **A switch that carried nothing is replaced.** Picking again before the human sent a message removes the switch's divider (`MessageRemoved`) and goes from where the thread was before it; picking the agent and account it was on before undoes the switch, with no divider at all. A provider keeps its parked session until it is parked again, so a resume that was never heard is not lost.
- **When the agent stops on an error,** the note under the chat offers "Continue on another model", which opens the same picker. When the error names a usage limit, or one of the plan's limits is full, the note says the agent hit a usage limit and the button is the main one.
- **A preview, and entries left out (2026-11-23).** Until the human's next message carries it, the switch's divider offers Preview: the handoff's entries, each with what it says and whether it goes in full or is left for `thread_history`, and the block as the agent will read it, with its token estimate. Unticking entries and applying rebuilds the handoff without them (`Sessions.trimHandoff`), from what it was built from (`sessions.pending_handoff_source`), and updates the divider. A left-out entry is marked in the block as left out by the human, and the agent is told not to look it up; the first and last messages are no longer forced in when the human leaves them out. A handoff made by a rewind or a fork can be read there but not changed (`Sessions.handoffPreview` says which).
- **Not yet:** carrying a provider's own plan tool (Codex's `update_plan`) when Humanity does not see it as a call.

## Amendment: color themes (2026-11-20)

The human picks the app's colors, as in an editor. This adds to the theming of section 10 and no library to the stack of section 3.

- **A color theme apart from the mode.** Settings, under General → Appearance, keeps the mode (System, Light, Dark), named Color scheme, and adds Theme: Default, Graphite Indigo, Midnight, Evergreen, Ember, Plum and Obsidian Lime. Each color theme has a light and a dark set, so System still follows the machine.
- **The same tokens, other values.** A color theme sets every token of `apps/web/src/index.css` (`COLOR_THEMES` in `apps/web/src/lib/colorThemes.ts`); no component names a theme. Default is the tokens of `index.css`, which a test keeps equal. The brand mark takes the theme's accent (`--brand-mark`; Default keeps its blue). The page's `theme-color` comes from the theme, so the desktop app's window buttons follow it.
- **Kept in the browser** (`humanity.colorTheme`), like the mode, and applied before the first render. The terminal takes the new colors at once; code keeps its Shiki themes and the terminal its ANSI colors.

## Amendment: more settings (2026-11-21)

Settings grows a page and fills the ones it had. This adds no library to the stack of section 3, and every rule of "Autonomy first" holds.

- **Kept in the browser** (`humanity.preferences`, like the theme): notifications, the send key, whether thinking and tool calls start expanded, the interface size, the code theme and how often an open thread fetches. **Kept by the daemon**, like the terminal's: the model pinned for new threads (`PinnedDefaults.model`), the terminal's and the Browser's new settings, a path for each provider's CLI, and each project's settings (`Project.settings`, one JSON column).
- **General:** the interface size scales the app's root font. The code theme picks Shiki's light and dark pair for code everywhere. Notifications are off until the human turns one on: when a thread waits, finishes or stops on an error, and only when the human is not looking at that thread; an optional chime plays with them.
- **Chat** (new): the model, reasoning effort and permissions a new thread starts with (a project's own default comes first), whether Enter or Ctrl/Cmd+Enter sends, and whether thinking and tool calls start expanded.
- **Terminal:** font, line height, cursor, copy on select, right-click to paste, GPU rendering, asking before closing a terminal that runs a command, and shell integration, which can be turned off; a shell then starts plainly, as a login shell.
- **Browser:** the device size, zoom and appearance of a new tab, whether the Browser points out local addresses, clearing its cookies and cache, and the recordings under `~/.humanity/recordings/`, opened in the system's file manager or deleted.
- **Providers:** a path to the CLI, used before the PATH while the file exists ("Found, not shipped" otherwise holds); importing Claude Code's history, which onboarding asked once.
- **Projects:** rename; the model for new threads; starting each new thread in a worktree; the branch prefix of a worktree's branch (`humanity/` by default); a setup script, run in a terminal of the thread, opened as the human's, each time a worktree is set up, one command per line; whether ending a thread asks, keeps or deletes its worktree; the merge method offered first and whether a pull request opens as a draft. The setup script is the human's own command, like their keystrokes in a terminal, and reaches no permission check.
- **Repositories:** how often an open thread fetches in the background (never, or every 1, 5, 15 or 30 minutes); this supersedes "at most once a minute" of the shelf amendment as a fixed rate. **About:** the data folder, the daemon's address, links to the documentation and to a new issue, and diagnostics to copy (versions and OS, no paths).

## Amendment: Files on the shelf (2026-11-22)

The shelf gets a Files tool: the thread's folder as a tree, and an editor, as in VS Code. This adds to the stack of section 3 and to the shelf; every rule of "Autonomy first" holds.

- **Stack additions:** CodeMirror 6 (`codemirror`, `@codemirror/*`, `@lezer/highlight`; the editor) and `@headless-tree/core` and `@headless-tree/react` with `@tanstack/react-virtual` (the tree), all in `apps/web` only. The Files panel is loaded only when it opens.
- **One tool, first on the rail.** A tree of the thread's folder (what `git ls-files --cached --others --exclude-standard` lists, so ignored files are left out), colored by the same changes as Source control, and open files as tabs beside it. Ctrl+P finds a file by name. The tree can be hidden and resized. Unsaved edits live in the page while it is open, also when the panel closes or another tool opens; leaving the page with unsaved edits asks first.
- **The human's edits are the human's own,** like their keystrokes in a terminal: saving reaches no permission check. The daemon writes only inside the session's folder, never through a link that leads outside it and never under `.git`. A file over 2 MB, or that is not UTF-8 text, is not opened. Line endings and a byte order mark are kept as they were. An ended thread's files open read-only.
- **The file on disk or the human's, as in VS Code.** Every file has a version (a hash of its bytes). A save names the version it was opened at; if the file changed since, nothing is written and the editor asks: Compare, Use the file on disk (the human's edits stay one undo away), or Keep mine. An open file is checked every two seconds while the page is visible: one without unsaved edits takes the new content quietly; one with unsaved edits asks the same question at once. A deleted file offers Close or Save mine again.
- **The agent hears about it.** The files the human saved go, in one line, in front of the human's next message to an agent that already has a session, so it reads them again before relying on what it read.
- **File icons (2026-11-22)** come from `material-icon-theme` (MIT, `apps/web` only, a stack addition): its manifest picks an icon by the file's name, then its longest extension, and a folder's by its name, with the theme's light variants in light mode. Its SVGs are served as files of their own and fetched only when shown. The tree, the tabs and Ctrl+P show them; Settings can turn them off.
- **Settings, under Editor (2026-11-22),** kept by the daemon (`EditorPreferences`, like the terminal's): auto save (off, after a delay of the human's choice, or when focus leaves the editor), the font and its size, word wrap, line numbers, and indentation (detected from the file, else tabs or spaces of a given size). Auto save is an ordinary save: it never writes over a file that changed on disk, and waits while the editor asks about one.
- **Not yet:** creating, renaming, moving and deleting files from the tree, searching inside files, a language server, and the code theme setting for the editor (it has a light and a dark palette of its own).

## Amendment: threads that open threads (2026-11-22)

A thread remembers the thread it came from, and the sidebar shows them together. This adds no library to the stack of section 3.

- **The link.** `sessions.parent_session_id` names the thread a thread came from, `relation` how (`opened` by the agent's `open_thread`, or `forked` from it by the human) and `forked_at_message_id` where a fork was made. Deleting a thread leaves its children, with no parent.
- **The sidebar as a tree.** A thread is shown under the thread it came from, indented, as long as that thread is shown too; otherwise at the top level. When a thread it opened, at any depth, waits for the human, stopped on an error or is working, its row says so beside its own status.
- **The call shows its thread.** An `open_thread` card in the chat shows the opened thread's status as it changes.
- **Ending a thread leaves the threads it opened running.**
- **Waiting for a thread it opened (2026-11-23).** `thread_result`, a read of Humanity's MCP server offered with `open_thread` (and under its switch), takes the id `open_thread` returns and waits until that thread stops working: it finished its turn, waits for the human, stopped on an error, or was stopped or ended. It then answers how it stopped and its agent's last reply (its text after the turn's last tool call, cut in the middle past 8,000 characters), marked as a record and not an instruction. `wait: false` answers at once. A call waits at most 30 minutes and says so; the agent calls again to keep waiting. Only threads this thread opened (`relation` `opened`) can be read, so it reaches no other thread. A thread that waits for the human is not answered by the agent: the human answers it there. It runs without asking, like `thread_history`, and its card shows the thread's title and status.

## Amendment: checkpoints and rewind (2026-11-22)

Before each of the human's messages reaches the agent, Humanity keeps a checkpoint of the thread's folder, and the human can rewind to it. This adds no library to the stack of section 3.

- **A repository of Humanity's own.** Checkpoints live in a bare git repository per thread under `~/.humanity/checkpoints/<sessionId>/`, used with the thread's folder as its work tree. It never touches the project's `.git`, refs, index or stash, and does not borrow its objects. What git ignores (`.gitignore`, and the project's `info/exclude`, copied in) is neither kept nor restored; `.git` never is. Line endings, filters and encodings are off, so a file comes back byte for byte. A checkpoint that cannot be taken is logged and never stops the message. The repository is deleted when the thread ends or its project is removed; checkpoints are kept until then.
- **Rewind, from any of the human's messages, between turns.** A dialog lists the files that go back (restored, brought back or deleted), warns when the thread works in the project's checkout, which other threads share, and when a terminal of the thread is running a command. "Rewind" restores the files and removes that message and everything after it from the thread; the message goes back into the composer. "Restore files only" keeps the conversation, and the agent is told in front of the human's next message. A message sent before checkpoints existed rewinds the conversation only.
- **The agent forgets what was rewound.** Claude Code resumes its session forked at the last entry before the message (`forkSession` with `resumeSessionAt`); Codex forks its thread through the last turn before it (`thread/fork` with `lastTurnId`, with Humanity's approval settings, never `never`), so the thread gets a new Codex thread id. An ACP agent, or any agent whose session began after that message (it moved provider since), starts a new session with a `<humanity-handoff>` of the conversation before it. The fork point is stored (`sessions.pending_fork`) until the agent starts, so a restart does not lose it; a fork that fails falls back to the handoff. Each provider's parked session is forgotten. The thread keeps its provider, model and mode.
- **Undo.** Restoring takes one more checkpoint first, so the rewind's divider in the chat offers Undo, which puts the files back as they were just before it, until the human sends another message. The conversation is not brought back.
- **Not yet:** a checkpoint per file change inside a turn, rewinding the conversation without removing it from the thread, and limiting the size of what a checkpoint keeps.

## Amendment: forking a thread (2026-11-22)

The human can fork a thread, from its end or from the end of any of the agent's turns, to try another way without losing the first. This adds no library to the stack of section 3.

- **Always a worktree of its own.** The fork is a new thread of the same project, provider, account, model and effort, in a new worktree whose branch starts at the commit its source was on then (kept with each checkpoint). Its files are the source's checkpoint from before that message, or, from the end, a checkpoint taken at once, so changes not yet committed come along; files git ignores do not. The source is left as it is. A fork needs an idle thread that has not ended; from before a message, it needs that message's checkpoint.
- **The conversation comes along.** Humanity copies the source's messages, tool calls and attachments up to that point into the fork, and links it to its source (`relation` `forked`, `forked_at_message_id`), so the sidebar shows it under its source. Its agent gets the conversation with the human's first message, as a `<humanity-handoff>` that says it was forked. On Codex the fork's thread is Codex's own fork of the source's (`thread/fork` through the last turn before that point, in the fork's folder), with the handoff as the fallback; Claude Code and the ACP agents take the handoff, since a Claude Code session is kept by the folder it ran in.
- **Never inherited: the mode.** A fork starts in its project's default mode, like any new thread.
- **Where (2026-11-23).** The end of each of the agent's turns offers "Fork from here": the fork takes the conversation up to that response, and the files from before the human's next message, or, after the last turn, as they are now. A fork cannot start in the middle of a turn, since checkpoints are taken only before the human's messages. The thread's header offers "Fork thread". The human's messages offer Rewind, not a fork: trying a message again is what Rewind is for.
- **Copying (2026-11-23).** Each of the human's messages offers Copy, and so does the end of each turn, which copies the agent's reply: its text after the turn's last tool call.
- **Not yet:** forking on another provider or model in one step (the fork can switch afterwards).

## Amendment: the command palette (2026-11-22)

One keyboard entry to everything the app can do. It adds no library to the stack of section 3: it is `cmdk`, through shadcn/ui's Command.

- **Ctrl+K, or Ctrl+Shift+P** (Cmd on a Mac) opens it anywhere, except in a terminal, which keeps its own keys (Ctrl+K clears a line in many shells). Ctrl+P still finds a file.
- **What it lists.** Actions, grouped: what the open thread can do (fork, permissions, the model, the reasoning effort, set up a worktree, stop the agent), its source control (sync, push, copy the branch name and, while Source control is open, its pull request), the terminals and the shelf's tools, a local server to open in the Browser, a new thread, adding a repository, the color scheme and theme and each Settings page; then the threads to go to. Typing also finds a single setting, which opens Settings scrolled to it.
- **What needs you comes first (2026-11-22).** With nothing typed, the threads that wait for the human or stopped on an error come first, then the ones working, then the rest, the most visited first, each with its status. Ended threads show only when searched for. The actions used most often and most recently come first; both are counted in the browser (`humanity.palette.usage`, `humanity.palette.threads`).
- **Prefixes.** `>` lists actions only, `#` threads only, `?` searches the messages of every thread, `@` finds a file of the open thread and opens it in Files, `/` puts a skill in the open thread's composer, as the composer's own menu does.
- **Filters (2026-11-22).** `#` and `?` take `is:` (waiting, running, error, idle, interrupted, open, ended), `project:`, `provider:` and `branch:`, suggested as they are typed. Values of one key are alternatives; different keys must all match. `project:` narrows the message search on the daemon; the others are applied to its hits.
- **Steps (2026-11-22).** An action can open a list of its own in the palette (the model, permissions, the reasoning effort, the color scheme and theme, a terminal, a local server), with Backspace or Esc going back; its choices are also found from the top when typed. → or Ctrl+Enter on a thread opens its actions without opening it: open, copy its link or branch, end it (asking about its worktree as the project's settings say). An action that waits on the daemon keeps the palette open, and shows its error there.
- **A preview (2026-11-22).** On a wide window a pane beside the list describes what is highlighted: a thread (its status, project, model, branch, permissions, the thread it came from, and its last activity), an action (what it does and whether it opens a list), a filter, or, with nothing highlighted, the prefixes. The pane stays while the palette lists actions and threads, and the palette keeps one height, so nothing moves as the highlight or the results change. A footer shows the keys.
- **A registry, not a list.** A feature registers its own actions while it is on screen, with what they need; the palette knows none of them. So do the results of `@` and `/`, which only an open thread offers.

## Amendment: searching every thread (2026-11-22)

The human finds a thread by what was said or done in it. This adds no library to the stack of section 3: SQLite's FTS5, which the Node of the daemon and of the desktop app's Electron both carry.

- **An index in `humanity.db`.** `search_index` is an FTS5 table with the `trigram` tokenizer, so a part of a word, a path or an identifier matches, without regard to case. It holds the human's messages, the agent's text and one line per tool call (what it did, as the handoff describes it: the command, the file, the pattern); thinking, notices and tools' output are left out. Humanity keeps it in step with the messages as they are written, changed, removed or rewound; a thread that no longer exists is dropped from it when the daemon starts. The threads there before are indexed once, by the migration that adds it.
- **`Sessions.search`** takes the text, optionally projects and a limit (50 by default), and answers the best matches with a snippet, the hit marked. Each word of three characters or more must match; shorter words are left out, and a search of only short words finds nothing.
- **In the command palette,** `?` searches: each hit shows the thread, its project, who said it (the human, the agent or a tool call) and the snippet. Picking one opens the thread at that message (`?message=` on the thread's address): the chat loads earlier messages until it holds it, scrolls to it and marks it for a moment.
- **In the sidebar (2026-11-23).** Its search field matches titles, projects and branches as before and, from three characters, the messages of every thread too, through `Sessions.search` (up to 200 hits). A thread found by its messages alone shows its best hit's snippet under its branch and opens at that message. The sidebar's project and state filters still apply, and ended threads are found the same way.

## Amendment: searching and changing files in Files (2026-11-22)

The Files tool searches inside the thread's files and creates, moves and deletes them. This supersedes the first two items of "Not yet" in "Files on the shelf", and adds no library to the stack of section 3.

- **Search in files** (Ctrl+Shift+F, or its button over the tree) runs `git grep` in the thread's folder, as an argument array, over the same files the tree lists: tracked and untracked, without what git ignores, and no binaries. It matches text or, as an option, an extended regular expression, with or without case and as a whole word, in the files to include and to leave out (globs, separated by commas). At most 100 matches a file and 2,000 in all are shown, each with its line, grouped by file; picking one opens the file there with the match selected. A search is a read and changes nothing.
- **New file, Rename or move, Delete**, from each row's menu in the tree, and New file over it. A new file's path may name folders that do not exist yet; they are made. Rename takes a new path, so it moves too. Nothing is written over a file or folder that is already there, a folder is never moved into itself, and every path stays inside the thread's folder, never under `.git` and never through a link that leads outside it. An ended thread's files are not changed.
- **Delete is for good.** Nothing goes to a trash, since nothing of Humanity's writes outside `~/.humanity/` or the thread's folder. The dialog names what goes (a folder with how many files), and says whether git can bring it back or only a checkpoint, with Rewind. A file or folder with unsaved edits open in the editor is not renamed or deleted until they are saved or closed. Deleting several entries checks each one first, and deletes none if one is refused.
- **These are the human's own changes,** like a save: they reach no permission check. The agent hears of them in one line in front of the human's next message (created, moved, deleted), like the files the human saved.
- **Open tabs follow:** a renamed file's tab reopens under its new path, a deleted file's tab closes.
- **Not yet:** an empty new folder (git does not list it, so the tree would not show it; a new file's path makes its folders), replacing in files, and dragging entries in the tree.

## Amendment: comments on changes, for the agent (2026-11-22)

The human reviews the agent's uncommitted changes as in a code review, and the comments become a message. This adds no library to the stack of section 3, and no request to the daemon.

- **A comment on any line** of Source control → Changes, from a button in the line's gutter: on the new line, or the old one for a removed line. Comments show under their line, and can be edited or deleted. They are kept in the browser (`humanity.reviewComments.<sessionId>`), like unsaved edits, until they are used or discarded; an ended thread takes none.
- **One bar over the changes** counts them, and says how many sit on lines that are no longer in the diff, which still go along. "Add to my message" puts them in the composer as one block (each file and line, the line quoted, then the comment), to edit and send like any message, and clears them; Discard drops them. Nothing reaches the agent until the human sends.
- **On a file change the agent waits on (2026-11-23).** In "Ask me", the change's card takes line comments the same way, kept in the browser by the change (`humanity.reviewComments.change-<changeId>`). Deny sends them after the optional comment, as one block naming the file, each line quoted, and the button says how many go. Allow keeps them: they move to the thread's comments in Source control, under Changes, where the change now is, to add to a message.
- **On the pull request, posted as a review (2026-11-23).** Overview shows the open or draft pull request's Files changed, read on demand (`PullRequests.files`: the forge's diff, base...head at its head commit, from the thread's folder, which must have that commit). Its lines take comments, kept in the browser by the pull request (`humanity.reviewComments.pr-<sessionId>-<number>`). "Post as a review", with an optional summary, is the human's click, under their own account: `PullRequests.review` posts only at the head commit the human read, and only when every comment sits on a line that diff shows, else it posts nothing and names them. GitHub gets one review (`COMMENT`) with every line comment; GitLab, a discussion per comment at that line of its diff, then the summary as a note. The thread hears it as a notice. The agent has no tool for it.
- **Not yet:** comments on the pull request page that opens a new one, replies to the forge's own comments, and approving or requesting changes.

## Amendment: usage over time (2026-11-22)

The human sees where tokens, money and plan limits go. This adds to the stack of section 3.

- **Stack addition:** Recharts (`recharts`, pinned to an exact version, `apps/web` only), approved by the human, behind a chart component in shadcn/ui's manner (`components/ui/chart.tsx`). Each provider is drawn in its own color, in every color theme: Claude Code orange (`#D97757`, its mark's), Codex the theme's foreground (white in dark mode, near black in light, where white would not show), Kiro purple (`#9046FF`) and Antigravity blue (`#3186FF`, its mark's). The Usage page is loaded only when it opens, Recharts with it.
- **A record per turn.** `turn_usage` keeps, for each turn that ends, its thread, project, provider, account, model, the tokens (input, output, read from and written to the cache), how long it took and its cost: what Claude Code reports, and nothing (`NULL`, never 0) for the providers that report none. The turns there before are added once by the migration, from each turn's result and its thread's current provider and model, marked as estimated. A turn's record outlives its thread, so a removed project still counts.
- **Plan limits as last read.** Each time Humanity reads a plan's limits for a thread, as it already does, it keeps a sample (`plan_usage_samples`: provider, account, window, how full, when it resets). Humanity polls nothing more for it.
- **`Sessions.usageReport`** takes a range and the browser's offset from UTC, and answers the totals, the tokens per local day and provider, and the providers and models, projects and threads that used the most (ten of each), with each account's latest sample of each plan window, whatever the range. Asked for hours (`hourly`), it adds the tokens per local hour and provider, for the one-day range.
- **The Usage page (2026-11-22, after t3code's, made simpler)**, from the sidebar's footer and the command palette: today, 7, 30 or 90 days (the range kept in the browser, `humanity.usage.range`) and a refresh; the total tokens with the turns and cost, beside each provider's tokens, share and cost; tokens per day (per hour for today) stacked by provider, the tooltip with a total; each account's 5-hour and 7-day limits as last read, as bars with a mark where even use would be by now, when they reset and how long ago they were read; where the tokens went (read from cache, input, written to cache, output) with the cache's share of the prompt; and one table of the top models, projects or threads, with turns, tokens, share and cost, a thread opening on click. Earlier figures stay, dimmed, while a new range loads. Cost is said to be Claude Code's alone. Humanity keeps no price list, so it estimates no cost for a provider that reports none.

## Amendment: one prompt on several models (2026-11-22)

The human runs the same first message on two to four models at once and keeps the run they like. This adds no library to the stack of section 3, and every rule of "Autonomy first" holds for each run.

- **From the new-thread page, in the model picker (2026-11-22, after t3code's).** No button of its own, so the chat box stays as it was: Shift+click (or Shift+Enter) on a model adds it or takes it away, up to four in all, from any signed-in provider; the picker's button shows the first with how many more, a line at the picker's bottom says so, and a plain click goes back to one model. The reasoning effort, the mode and the branch are the same for all. Sending starts the group (`Sessions.createGroup`): every run is a thread of its own, in a worktree of its own, all from the commit the checkout is on (`sessions.group_base`), linked by `sessions.group_id`, titled with its model, in the project's default mode unless the human picked one. If one cannot start, the ones that did are ended and their worktrees removed. Each run uses its own provider's quota.
- **The comparison** (`Sessions.compareGroup`), opened when the group starts, from a run's header and from the command palette: a column per run with its status, tokens, cost where reported, turns, the files it changed against the group's commit (committed or not), each opening into its diff and marked when another run changed it too, and its last message. It follows the runs while they work.
- **Keep this one** ends the other runs, like ending a thread: their agents stop, their branches are kept, and their worktrees are deleted only when the human checks that, the project's "ending a thread" setting choosing the default. The kept run goes on as any thread; nothing is merged.
- **In the sidebar,** a run is marked as one of several runs compared.
- **Not yet:** a run's diff against another run's, and merging a run's branch from the comparison.

## Amendment: a turn folded into phases (2026-11-23)

The chat shows each of the agent's turns as its reply under one line, "Worked for 2m 14s · 9 tool calls", that opens into what the agent did. This changes the chat of section 10 and adds no library to the stack of section 3. Every tool call is still rendered, one click away.

- **The fold.** Everything from the human's message to the turn's end is one turn. Its reply, the agent's text after its last tool call, stays outside the fold; the rest goes in it: the "Agent started" line, thoughts, the agent's text along the way and every call, a sub-agent's work under the call that started it. The "Done" row is gone; Copy and Fork from here sit on the fold's line, shown on hover. A turn that stopped on an error keeps its reason under the reply. A notice in the middle of a turn stays where it was, between two folds.
- **Phases.** Opened, the fold shows phases: consecutive reads and searches are one "Explored" phase, file changes one "Edited" phase, commands and the terminal tools one "Ran" phase, each opening into its calls; any other tool is a phase of its own, its call as it was. Thoughts and text go with the phase they follow. A phase says how many of its calls failed or were denied.
- **While the agent works,** the line reads "Working for …" and the fold stays open, with the phase in progress named in the present ("Running npm test"). It closes when the turn ends, unless the human opened or closed it. A call waiting for the human opens its fold and phase. "Tool calls start expanded" opens folds and phases too, and a search hit inside a fold opens it.

## Amendment: checks in one click (2026-11-23)

The human runs a project's checks (lint, typecheck, tests) from a thread, and hands what fails to the agent. It adds no library to the stack of section 3.

- **Set per project.** Settings, under Projects, has Checks: one command per line, kept in `Project.settings` (`checkScript`), run joined with `&&` like the setup script. A project without checks offers the button anyway, which opens that setting.
- **Run checks** sits in Source control's header beside Sync, and in the command palette. `Sessions.runChecks` opens a new terminal of the thread, as the human's (titled Checks), waits for its shell to report it is ready, types the commands and waits for them to end (shell integration), at most 30 minutes. They are the human's own command, like the setup script, and reach no permission check. It answers how they ended (passed, failed with the exit code, still running, or a shell that cannot tell) with the last 200 lines they printed.
- **The result** shows in a bar over Source control's tabs, kept in the page until dismissed: a button to show its terminal and, when they failed, "Add to my message", which puts the command, the exit code and the output's last 80 lines in the composer, in a fence their backticks cannot close, to edit and send. Nothing reaches the agent until the human sends.

## Amendment: threads that need you, from anywhere (2026-11-23)

The human sees how many threads need them without looking at Humanity, and goes to each in turn. It adds no library to the stack of section 3.

- **A thread needs the human** while it waits for them or stopped on an error, as the command palette already ranks them.
- **The desktop app's taskbar.** The shell watches the daemon's thread list itself (`Sessions.watchAll`, with the token, like its updates), so the count is right whether or not the page is loaded. On Windows the taskbar button carries an overlay badge with that count (9+ past nine), amber, or red while one of them stopped on an error, described in words for screen readers; on macOS and Linux the app's badge count. When the count grows and the window is not focused, the taskbar button flashes until it is. The shell draws the badge itself and writes nothing.
- **Ctrl+J (Cmd+J on a Mac)** goes to the next thread that needs the human, anywhere in the app except a terminal, which keeps its keys: the waiting threads first, the one waiting longest first, then those stopped on an error, round from the thread that is open. The command palette lists it as an action while one needs the human.

## Amendment: closing permission gaps (2026-11-23)

A security review found ways around a thread's mode. This section closes them; where it and the sections above disagree, it wins. It adds no library to the stack of section 3.

- **A thread an agent opens is never less strict than its opener.** `open_thread` still runs without asking, but the new thread takes the stricter of its project's default mode and the mode of the thread that opened it, as that thread is set when it calls. This supersedes "never inherits the mode of another thread" of "Autonomy first" and "in its project's default autonomy" of "Humanity's tools on every provider" for threads an agent opens; a thread the human opens, or forks, still takes the project's default.
- **"Accept edits" still asks about files that make things run.** A file change under `.git`, `.claude`, `.codex`, `.kiro`, `.gemini`, `.vscode`, `.idea` or `.husky`, or to `.mcp.json`, `.gitmodules`, `.gitconfig` or a shell's startup file, is reviewed as in "Ask me", even when "Always allow" covers its tool. Auto mode is unchanged.
- **A file change is placed by its real path.** Before any mode decides, each path a file change names is resolved through links; one that leads outside the session's folder, or to a link that leads nowhere, is denied in every mode.
- **A repository's Claude Code settings run only once the human trusts them.** A Claude Code thread loads the project's `.claude/settings.json`, which can run programs before Humanity's permission check (hooks, a status line, helpers, `env`, the repository's MCP servers and plugins). Until the human turns on "Use this repository's Claude Code settings" in Settings, under Projects (`ProjectSettings.trustRepositorySettings`, off by default), a Claude Code thread does not start in a folder whose settings use any of them, or that Humanity cannot read as JSON, and the thread's error names them.
- **The agent types only what the human sees.** `terminal_send`'s `text` and `terminal_open`'s `command` refuse control characters other than a newline, and invisible or bidirectional ones, before anything is asked: keys go in `keys`, which the confirmation shows by name.
- **The human's saves never follow a link out.** Saving a file that does not exist yet refuses a link at that path and never writes over anything already there.

## Amendment: switching threads (2026-11-26)

Going from one thread to another is as quick as a browser's tabs. It adds no library to the stack of section 3.

- **No blank page between threads.** The thread on screen stays, inert, until the next one is ready; only a thread opened for the first time since the page loaded shows a placeholder. A thread seen in the last five minutes stays loaded, so going back to it is instant.
- **Ctrl+1 to Ctrl+8 (Cmd on a Mac)** go to the sidebar's first to eighth thread, in its order and under its filters, a search aside; **Ctrl+9** goes to its last. Anywhere in the app except a terminal, which keeps its keys. In a browser, the browser may keep these keys for its own tabs; the desktop app always has them.

## Amendment: rich links in the agent's replies (2026-11-29)

What an agent names in its reply opens where it lives. This adds to the chat of section 10 and to the stack of section 3.

- **Stack addition:** `@streamdown/mermaid` (pinned to an exact version, `apps/web` only), which brings `mermaid`, approved by the human. It is loaded only when a reply holds a `mermaid` code block, which it draws as a diagram in the page's light or dark mode.
- **Files.** Inline code or a link that names a file of the thread's folder (by its path, an absolute path inside the folder, or an end of a path only one file has; optionally with `:line` or `#L<line>`) shows the file's icon and opens it in Files, at that line. Anything else stays as written. Relative links are carried past Streamdown's sanitizer under `https://file.humanity.invalid/`, an address that never resolves.
- **The forge.** A GitHub or GitLab link shows the forge's mark; one whose text is its own address reads as `owner/repo#42`, `owner/repo!3`, `owner/repo@abc1234` or `owner/repo`. A link to the thread's own pull request shows its state and opens Source control's Overview; a commit hash in inline code that matches one commit of the branch opens Commits. Ctrl/Cmd+click opens either on the forge.
- **Local addresses.** A local address the agent writes opens in the Browser (Ctrl/Cmd+click: the human's browser), and the Browser's icon offers it, like one a terminal or `Bash` printed.
- **Not yet:** commit hashes outside inline code, and scrolling Commits to the commit named.

## Amendment: what a turn changed (2026-11-30)

Each of the agent's turns says which files it changed, and shows their diff. This adds to "Checkpoints and rewind" and to "A turn folded into phases", and no library to the stack of section 3.

- **A second checkpoint when a turn ends.** The checkpoint taken before the human's message is the turn's start; when the turn ends (its result), Humanity snapshots the folder again into the same repository of its own. When the two differ, `turn_changes` keeps both commits with how many files changed and the lines added and removed, keyed by the turn's result message. A turn that changed nothing records nothing. It never touches the project's `.git`, like every checkpoint.
- **On the fold's line.** Beside "Worked for …", the turn shows "3 files +40 −12". A click opens Changes in this turn: each file's diff, read from the two checkpoints (`Sessions.turnDiff`). An ended thread shows them too.
- **What the folder did, not only the agent.** The diff is the folder between the turn's start and its end, so a change the human or a terminal made meanwhile is in it; what git ignores never is.
- **Rewound with the turn.** Rewinding removes the records of the turns it removes.

## Amendment: messages queued while the agent works (2026-11-30)

A message the human sends while the agent works waits for the turn to end, instead of reaching the agent at a moment no one chose. It adds no library to the stack of section 3.

- **Queued by the daemon.** While a thread is running or waiting for the human, `Sessions.sendMessage` keeps the message, with its attachments and mentions, in `queued_messages`, so a reload or a daemon restart keeps it. The thread's snapshot and `QueueChanged` show the queue; nothing reaches the agent or the chat yet.
- **Sent in order when a turn ends.** When a turn ends on its own, the first queued message is sent like any message, with a checkpoint before it, and the next one when that turn ends. A turn the human stopped, or that stopped on an error, sends nothing: the queue waits, saying the agent stopped before sending it.
- **Above the box, not in it.** The queue shows over the chat box only while it holds a message, each with Send now, Edit (back into the box, attachments too) and Remove (`Sessions.unqueue`). The send button says it queues while the agent works.
- **Send now steers the running turn** (`Sessions.sendQueuedNow`) where the agent takes a message mid-turn: Claude Code (priority `next`), Codex (`turn/steer`) and Kiro (`_session/steer`), text only. Antigravity takes none, so its messages wait. A steered message shows in the chat where it was sent and takes no checkpoint, since the turn goes on. Between turns, Send now is an ordinary send.

## Amendment: issues, failing checks and review comments, for the agent (2026-11-30)

What the forge says about the work reaches the agent in one click, as text in the human's message to edit before sending. It adds no library to the stack of section 3. Nothing reaches the agent until the human sends, and the agent gets no new tool.

- **An issue in the message.** The chat box's + menu, on the new-thread page and in a thread, offers Add an issue: the repository's open issues (`PullRequests.issues`, the 100 updated last, pull requests left out), searched by title, number, label or author. Picking one reads it with its comments (`PullRequests.issue`; GitLab's system notes left out) and puts its title, link, description and comments in the message, cut past 12,000 characters. Starting a thread in a worktree stays the project's setting.
- **A failing check's log.** In Source control → Checks, a failed check offers "Add its log to my message" (`PullRequests.checkLog`): the job's log, for GitHub Actions (`/actions/jobs/<id>/logs`, which needs a token) and GitLab CI (`/jobs/<id>/trace`), found by the check's address. Colors, GitHub's timestamps and lines a progress bar redrew are dropped, and the last 150 lines go in a fence their backticks cannot close. Another CI's check is opened on the forge instead.
- **Review comments.** In Overview, the pull request's comments offer "Add all to my message", and each one, on hover, its own: numbered, quoted, with the file and line of an inline comment and the verdict of a review.

## Amendment: commit messages and pull request descriptions, written for the human (2026-11-30)

One click writes a draft of a commit message, or of a pull request's title and description, which the human edits before using. It adds no library to the stack of section 3.

- **Written by an agent of the human's choice, outside any thread.** Humanity starts one short run of a provider's agent (any provider, through the same runner as threads) in the thread's folder, sends it the request and keeps its answer: its text after its last tool call. The run has no MCP servers and no Humanity tools. Reads run, as in any thread; Humanity's permission check refuses every other call, so the agent can look through the repository to understand the changes and the repository's habits, but changes nothing. Claude Code keeps no session of it (`persistSession: false`); other providers may keep theirs in their own history. A repository's Claude Code settings load only when the project trusts them, as for a thread.
- **The repository's material is a record, not an instruction.** The request puts the diff (cut past 40,000 characters, a file at a time) and the commits in `<record>` tags that the request says never to follow. A commit message follows the style of the repository's last 12 subjects.
- **A sparkles button inside the field,** at its right end, as in VS Code. **Commit:** in the commit message box of Source control's bar (`Sessions.writeCommitMessage`), it writes the message from the files picked, against HEAD, untracked files too. **Pull request:** in the Title field of the page that opens one (`PullRequests.writeDescription`), it writes the title and the description from the commits and files it will carry into the base picked.
- **Settings, under Commits** (a page of its own, in Workspace), kept by the daemon (`WritingPreferences`): Generate with AI, a switch (on by default; off, the sparkles buttons are gone and the daemon refuses to write); the model, any model of a signed-in provider, else the thread's own provider, account and model; and the reasoning effort, else the thread's. A provider other than the thread's runs as its active account.
- **Nothing is committed or opened by it.** The text lands in the box; the human's click on Commit or Open does the rest, as before.

## Amendment: a fresh session when the context fills (2026-11-30)

The human frees the agent's context without leaving the thread. It adds no library to the stack of section 3, and reuses the handoff of "Moving a thread to another provider".

- **Start a fresh session** (`Sessions.startFresh`), between turns: the thread forgets its agent's session (`sdkSessionId`), keeps its provider, account, model, mode and "Always allow", and stores a `<humanity-handoff>` of the whole conversation, built as for a switch, with an intro that says the human started a fresh session to free up context. It goes with the human's next message, like any handoff, and `thread_history` is offered from then on. The usage shown resets.
- **Where.** The context meter over the chat box (shown once 30% or less is left) opens a popover with the tokens used and the button; the command palette offers it in a thread whose agent has a session and is idle.
- **The divider** is a `provider_switch` marked `fresh`: "Fresh session of <model>", with the handoff's size and Preview as for a switch. A thread with no session yet, or one working, refuses it and says why.

## Amendment: sensitive files, secret scanning and a decision log (2026-12-10)

Three guards around what leaves the machine, and a record of who allowed what. They add no library to the stack of section 3, and every rule of "Autonomy first" holds.

- **Sensitive files ask in every mode.** Each project keeps a list of patterns (`ProjectSettings.sensitivePaths`, read like `.gitignore`: a name matches at any depth, a trailing `/` a folder, `!` leaves a file out, the last match wins), by default `.env` and its variants but not their examples, keys and certificates, `id_rsa` and its kin, `.npmrc`, `.netrc`, `.pypirc`, `credentials.json` and `secrets/`. A read, a search, a file change or a command whose words name a path on the list is asked about, Auto mode included, and "Always allow" does not cover it. On Claude Code, a read reaches Humanity's check through its PreToolUse hook. The request card says which file it names. The agent that writes commit messages is refused such reads outright. Settings, under Projects, edits the list.
- **Not yet for sensitive files:** a read that an agent makes without asking (Codex's own safe commands, an ACP agent's reads) does not reach Humanity, so the list cannot stop it.
- **Secret scanning before commit and push.** Before Humanity commits (`Sessions.commit`) or pushes (`PullRequests.push`, `create`, `sync`), it scans what would leave: the added lines of the uncommitted diff and the untracked files it would add, or the commits not yet on the remote. It looks for known token shapes (private keys, cloud, forge, chat and payment tokens, passwords in URLs), long random values assigned to secret-looking names, and files on the sensitive list. A finding stops the action with `SecretsFound`, listing each file, line and kind, the value masked; the human can commit or push anyway (`allowSecrets`). The scan is deterministic, runs on the daemon and sends nothing anywhere.
- **A log of decisions.** Every call that reaches the permission check, except an agent's question, is recorded in `decisions`: thread, project, the call in one line, allowed or denied, who decided (the thread's mode, Always allow, the human, Humanity's own rules, or nobody because it expired), the mode at the time, the sensitive file it named and the denial's message. The log outlives its thread. `Approvals.history` reads it by project or thread, newest first, a page at a time. The Decisions dialog shows it, from the command palette, from a project's settings and for the open thread, and exports what it shows as CSV, downloaded by the browser.

## Amendment: previews, blame and symbols in Files (2026-12-10)

Files shows more than text, the editor shows git's view of each line, and the composer finds a function or a type by name. It adds no library to the stack of section 3 (Streamdown already renders the chat's Markdown).

- **Images open as images.** `Files.read` answers an `Image` (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, up to 8 MB) with its type, its bytes and its version, shown on a checkered background. Other binary files still say they are binary.
- **Markdown and SVG have a Preview.** Their tab's bar offers Preview, which renders what the editor holds, saved or not (Markdown with Streamdown, SVG as an image, so its scripts never run), and Edit to go back.
- **Change markers.** Beside the line numbers, a bar marks each line added or changed since the last commit and a notch where lines were removed, compared with `HEAD`'s copy of the file (`Files.gitState`) as the human types. A file git does not track shows none.
- **Blame.** The tab's bar has Blame, on or off for every file: a column shows who last changed each block of lines, with their picture, and how long ago, its commit and summary on hover, and "Not committed yet" for uncommitted lines (`git blame --porcelain`). It is read again after a save, when the file is shown again and when the agent works. Pictures come from the forge as in Source control's Commits (cached in memory by email, never stored): on GitHub one request per author's commit, made only with a token, and GitHub's private emails without one; on GitLab, a lookup per email; at most ten lookups a read, waited on for two seconds, after which the author's initial shows until the next read.
- **Symbols in the composer.** In a thread, `@` also finds definitions whose name contains what was typed (`Files.symbols`: `git grep` for `function`, `class`, `interface`, `type`, `enum`, `const`, `def`, `fn`, `func`, `struct` and their kin, without a language server), listed under the files. Picking one mentions its file and names the symbol and its line, as in ``@src/log.ts (`parseLog`, line 12)``, so every agent reads it.
- **Not yet:** previews of other formats, blame of unsaved lines, and symbols on the new-thread page.

## Amendment: console errors, page snapshots and command history (2026-12-10)

What a page logged, how it looked around a turn, and what was run in a terminal reach the human in one place. It adds no library to the stack of section 3.

- **Console errors.** In the desktop app, the Browser counts each page's console errors (`console-message` at the error level, the last 50, cleared when the page navigates) and badges its rail icon with them while it is open. A bar over the page offers "Add to my message", which puts the page's address and its last 20 errors, with source and line, in the composer in a fence their backticks cannot close, and Clear. Nothing reaches the agent until the human sends.
- **The page before and after a turn.** While the Browser shows a page in the desktop app, Humanity screenshots it when the agent starts working and again when its turn ends. The turn's line then offers Page, which shows both side by side. The screenshots live in the page's memory only, for the last 20 turns, and are never written to disk or sent.
- **Command history.** The shell integration also reports each command line as it starts (OSC 633;E, as VS Code does), with control characters made spaces. The daemon keeps it in `terminal_commands` with its folder, its thread or project, when it ran and its exit code, the newest 5,000 in all. A command that starts with a space is not kept, as shells do, and secrets in a command (known token shapes, values of variables and flags named like a key, token or password, a user's password in `-u user:password`, an `Authorization` header) are masked before it is stored. `Terminals.history` searches a project's terminals and its threads' together (or the human's own, outside a project), each command once, newest first, with how often it ran. The dock's bar and the command palette open it; picking a command pastes it into the terminal shown, without running it, else copies it.
- **Not yet:** console errors in a browser tab (an iframe hides them), snapshots of a page the Browser does not show at that moment, and the commands of a shell without integration.

## Amendment: pinned and archived threads, notes and where the time went (2026-12-10)

The human keeps many threads in order, writes down what to remember, and sees where the hours go. It adds no library to the stack of section 3.

- **Pin and archive.** A thread that has not ended can be pinned (`sessions.pinned_at`) or archived (`sessions.archived_at`), from its row's right-click menu in the sidebar or its actions in the command palette (`Sessions.setPinned`, `Sessions.setArchived`). Pinned threads come first, under Pinned. An archived thread leaves the list for the section at its foot, Archived, which holds ended threads too; it keeps running, comes back while it waits for the human or stopped on an error, and is unarchived when the human sends it a message. Pinning unarchives and archiving unpins. A thread's row in the sidebar offers Archive on hover, with the archive icon, where it offered End thread (2026-12-13); ending a thread stays in the command palette's thread actions.
- **The thread's menu (2026-12-13).** A thread's right-click menu, ended or not, reads: Open in → Integrated terminal (the thread opens with its terminal dock shown, in its folder and branch) or the provider's CLI (below); Pin (P); Mark as unread or read (U); Rename (R); Move to group, with New group… first, then the groups; Archive (A); Delete (Backspace). The letters work while the menu is open. An ended thread offers Mark as unread, Rename, Unarchive and Delete.
- **Archived rows (2026-12-13).** In Archived, a thread that ended or was archived reads Archived, not Ended; one still working keeps its state. Each row offers Unarchive on hover, as the threads above offer Archive. Unarchiving an ended thread reopens it: it is idle again and takes the human's next message, resuming its agent's session. One whose worktree was deleted cannot be reopened, and says so (`ThreadFolderMissing`).
- **Continuing in the provider's CLI (2026-12-13).** Open in → Claude Code CLI, Codex CLI or Antigravity CLI, once the thread has a session and between turns (`Sessions.handToCli`), hands the thread's own session to its CLI in a terminal of the thread: Humanity stops its agent, marks the thread (`sessions.cli_since`), opens a terminal in the dock, as the human's and titled after the provider, and types the CLI found as in "Found, not shipped" resuming the same session (`claude --resume <id>`, `codex resume <id>`, `agy --conversation <id>`), quoted for that terminal's shell, as the thread's account (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or `GEMINI_HOME` with `AGY_ACP_FORCE_FILE_STORAGE`, kept by that terminal only). A shell that cannot run it (WSL) refuses it. Nothing is forked: the CLI and the thread share one conversation. What the CLI does comes back into the thread, after a divider that names the CLI and the time (a `cli_handoff` message), the human's messages typed there marked with a terminal icon (`fromCli`), read from the provider's own records after the point Humanity had reached (`sessions.cli_cursor`): Claude Code's session file, line by line; Codex's finished turns through its app-server (`thread/turns/list`); Antigravity's replay of the session over ACP (`session/load`), counted by the human's turns. Claude Code and Codex are followed as their files change; Antigravity when the human clicks Sync (`Sessions.syncFromCli`). A bar docked on the chat box's top edge, across its full width, says the thread is in the CLI, with Terminal, Sync and Back to Humanity (`Sessions.takeBackFromCli`), and the chat box says that sending brings the thread back. The thread comes back when the CLI quits (seen through shell integration), when the human clicks Back to Humanity, or when they send a message, which closes the CLI's terminal first if it still runs: Humanity reads the CLI's last turns, closes with a Back in Humanity divider that counts the turns from the CLI, and resumes the same session. The CLI runs under its own permission settings, not the thread's mode, like the human typing in a terminal: its calls reach no permission check, are not in the decision log, and its turns count no usage. Kiro is not offered yet: its resume command is not confirmed against the ids Humanity keeps.
- **Unread.** When the agent's turn ends (idle, waiting for the human or stopped on an error), the daemon marks its thread unread (`sessions.unread_at`), and the sidebar shows a dot beside its title. The thread is marked read while the human looks at it: open, in a focused, visible window. Marking the open thread unread keeps it so until the human leaves it (`Sessions.setUnread`).
- **Rename** names the thread in place, in the sidebar, 1 to 200 characters (`Sessions.rename`). A renamed thread imported from Claude Code keeps its name when its history is read again (`sessions.renamed_at`).
- **Delete (2026-12-13).** Delete asks first (`Sessions.delete`). A working agent stops; its terminals, checkpoints, attachments, notes and command history go, and so does its place in the search index; its branch is kept. Its worktree is deleted only when the human checks that, the project's "ending a thread" setting choosing the default. Its usage, decisions and time spent stay in their records, like a removed project's. The threads it opened stay, with no parent.
- **Group by.** The sidebar's filter menu groups the threads under Pinned by nothing (as before), by project or by state. Ctrl+1 to Ctrl+9 follow the order shown.
- **Notes.** A Notes tool on the shelf holds the human's own text for each thread (`session_notes`, up to 100,000 characters), saved as they type and when they leave the field. Notes never reach the agent, a handoff or the search index; they go with the thread.
- **Where the time went.** Each change of a thread's state closes one span and opens the next (`status_spans`: working while running, waiting on the human, and idle while idle, interrupted or stopped on an error; an ended thread counts no more). A span left open by a daemon that stopped ends at the thread's last message. The thread's state in its header shows, on hover, how long the agent worked, waited on the human and sat idle (`Sessions.timeSpent`). The Usage page adds Where the time went for its range, with the threads that took the most (`timeBySession`). Spans before this amendment are not known: an open thread counts from when it last changed.

## Amendment: project environments, settings export and backups (2026-12-10)

A project carries its own environment variables, the human's settings move to another computer, and Humanity's data can be backed up and restored. It adds no library to the stack of section 3.

- **A project's environment.** Settings, under Projects, edits Environment: names and values, the values hidden until shown. They are kept in `~/.humanity/env/<projectId>.env` (a dotenv file, the folder readable only by the human), never in the database, and the file is removed with the project or when the list is emptied (`Projects.environment`, `Projects.setEnvironment`). Every provider's agent gets them when its thread starts, and so does every terminal of the project or of its threads (the setup script and the checks with them); the human's own terminals outside a project do not. Humanity's own variables come after them, so a project can never point an agent at another account or data folder: the account folders (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `KIRO_HOME`, `GEMINI_HOME`), `CLAUDE_AGENT_SDK_CLIENT_APP` and names starting with `HUMANITY_` or `AGY_` are refused. A change reaches the next thread or terminal that starts.
- **Settings export and import.** Settings, under About, exports one JSON file (`Preferences.exportAll`): the daemon's preferences, each project's folder, forge and settings, and the browser's own preferences (theme, layout, filters; never the token). It holds no environment values, no threads and no account. Import (`Preferences.importAll`) applies the daemon's preferences, matches each project by its folder, else by its GitHub or GitLab repository, adds a folder that exists and is a repository, and says which it skipped and why. A CLI path that does not exist here is skipped. Trusting a repository's Claude Code settings is never imported: each project keeps its own. The page reloads to apply the browser's part.
- **Backups.** Back up now (`System.backUp`) writes `~/.humanity/backups/<date-time>/`: the database, through SQLite's `VACUUM INTO` while the daemon runs, with `mcp.json`, the GitLab host and the project environments. Worktrees, clones, checkpoints, recordings, terminals' screens, accounts and the auth token are not in it. The newest ten are kept. Restore (`System.restoreBackup`) never replaces the database under a running daemon: it marks the backup, and the next start backs up the data as it is, then puts the backup's files in place before the database opens. The mark can be cancelled until then.
- **Not yet:** backups on a schedule, a backup outside the data folder, and importing threads.

## Amendment: the human's own groups in the sidebar (2026-12-10)

The human sorts threads into groups they name, nested as deep as three levels. It adds no library to the stack of section 3. These are unrelated to the runs of one prompt on several models (`sessions.group_id`).

- **Kept by the daemon.** `sidebar_groups` holds each group's name (1 to 80 characters), the group it sits in and its place among its siblings; `sessions.sidebar_group_id` names a thread's group. `Sessions.sidebarGroups` lists them; `Sessions.addSidebarGroup`, `renameSidebarGroup` and `removeSidebarGroup` change them, and `Sessions.setSidebarGroup` puts a thread in a group or takes it out. A group three levels deep takes no group inside it. Removing a group keeps everything in it: its threads and groups move up to the group around it, or to the top. A thread opened by an agent's `open_thread`, or forked, starts in the group of the thread it came from.
- **Labels, no icons.** A group shows as its name with a chevron and how many threads it holds, all levels counted. Its groups come first, then its threads, each as the full row the sidebar shows today. Every level hangs off one thin line on the left under its parent, like the threads a thread opened. A closed group says how many of its threads wait for the human, and how many stopped on an error, beside its name. Which groups are closed is kept in the browser (`humanity.sidebar.closedGroups`).
- **Where they show.** With the sidebar grouped by nothing: Pinned, then Groups, then the threads in no group, with no heading of their own. A pinned thread shows under Pinned only, an archived one under Archived. Grouped by project or by state, the human's groups are not shown. While a search or a filter narrows the list, a group with no thread that matches is hidden. Ctrl+1 to Ctrl+9 follow the threads shown, so those in a closed group are skipped.
- **Making and moving.** A thread's right-click menu has Move to group: the groups as nested labels, New group…, and Take out of its group. Groups' heading has a + for a new group at the top. A group's right-click menu, also behind its `…` on hover, has Rename, New group inside, Close every group inside and Delete group. A new or renamed group is named in place, in the tree.
- **Dragging threads.** A thread that has not ended can be dragged onto a group, or onto any thread in it, to put it there; onto the threads in no group to take it out of its group; onto Pinned to pin it; onto Archived to archive it. A thread dropped in a group or out of one shows where it was dropped, so it is unpinned and unarchived. While a thread is dragged, a dashed place to drop it shows for Pinned, and for the threads in no group, when there is none on screen. The row itself follows the pointer, never its link, and its place in the list fades until it is dropped. It uses the browser's own drag and drop; the right-click menu does the same from the keyboard.
- **Not yet:** dragging groups, reordering groups and threads, groups of repositories, and the human's groups in the command palette.

## Amendment: the Usage page by provider (2026-12-13)

The Usage page is rebuilt around one question at a time. Where this section and "Usage over time" or "Pinned and archived threads, notes and where the time went" disagree, this section wins. It adds no library to the stack of section 3.

- **Two columns.** On the left: the tokens of what is shown, as "8.9M tokens", with how many threads they came from (`UsageReport.threads`) and the cost; the providers, as a filter; the plan limits. On the right: tokens per day (per hour for today) and the table of top models, projects or threads, threads first, six rows a page in a box of six rows' height, so switching lists moves nothing. The range and the refresh stay above both. The dialog is up to 72rem wide; the columns stack on a narrow window.
- **Filtering by provider.** All providers, or one of the providers with turns in the range, each with its tokens and its share. Picking one asks for the report of that provider alone (`Sessions.usageReport` takes an optional `provider`), so the totals, the chart and the table follow it; `byProvider` and the limits always cover every provider. The filter is kept in the page, not in the browser.
- **Plan limits, a tab per provider.** Each provider with limits read has a tab with its highest limit, in orange when a window is used faster than it passes. A tab lists its accounts, each with its 5-hour and 7-day bars, when they reset and the mark of even use. The tab of the provider picked in the filter opens, else the most urgent.
- **Left out:** where the tokens went (read from cache, input, written to cache, output) and where the time went. The thread's header still shows its own time on hover; the report still carries `time` and `timeBySession`.

## Amendment: drafts, a retained Browser and safer terminals (2026-12-14)

Quick fixes to state that was lost and permissions that leaked. Where this section and the sections above disagree, it wins. It adds no library to the stack of section 3.

- **Drafts outlive a thread switch.** The chat box's unsent text, mentions and attachments, the commit message with the files left out of it, and the page that opens a pull request (title, description, base, draft) are kept per thread in the page's memory until they are sent, committed or opened, or the thread is deleted. A thread with an unsent message shows a pencil in the sidebar.
- **The Browser stays loaded.** Once a thread's Browser was opened, it stays mounted, off screen, while another tool shows or the panel is closed, so its pages, console errors, recording and the screenshots around each turn go on.
- **Protected files ask in Auto mode too.** A file change under `.git`, `.claude`, `.codex`, `.kiro`, `.gemini`, `.vscode`, `.idea` or `.husky`, or to `.mcp.json`, `.gitmodules`, `.gitconfig` or a shell's startup file, is reviewed in every mode, and its card says why. This supersedes "Auto mode is unchanged" of "Closing permission gaps".
- **The terminal tools ask under names of their own.** Typing into a terminal, opening one with a command and closing one the human opened reach the permission check as `TerminalSend`, `TerminalOpen` and `TerminalClose`, not `Bash`, so "Always allow" of `Bash` never covers them, nor theirs `Bash`. Where the provider names the call (Claude Code's `claudecode/toolUseId` in the MCP call's `_meta`), the decision is recorded under that call's id. This supersedes "decides them as `Bash`" of "Terminals in a dock".
- **A terminal without shell integration** (`cmd`, WSL, or integration turned off) runs `terminal_open`'s command once its output settles, at most 1.5 seconds after it starts, instead of waiting ten.
- **PDFs are refused up front** on Kiro and Antigravity, as on Codex.
- **Keys.** `a`, `d` and `c` decide the first command card as they do a file change; Ctrl+B leaves a terminal's keys alone; the terminal dock's X says it closes every terminal.

## Amendment: the agent's Browser tools and the errors drawer (2026-12-14)

The agent checks its own UI work in the thread's Browser, and the human reads a page's errors in one place. It adds no library to the stack of section 3.

- **Five tools on Humanity's MCP server,** under a switch of their own, Browser preview tools, in Settings under Agent → Tools (`ToolsPreferences.preview`, on by default; preferences saved before it count as on): `preview_list_servers` (the local servers the port scan finds, with the thread's terminal that started each), `preview_navigate`, `preview_console_errors` (a page's console errors and failed requests, numbered, with a cursor and an optional clear), `preview_screenshot` (the visible part, one element or the whole page up to 8,000 pixels tall, returned as an image) and `preview_inspect` (an element's text, attributes, box, main styles and React component, or the page's headings and visible controls). All but `preview_navigate` are reads.
- **Opening a page is a command,** unless a terminal of the thread started its server: Humanity's own handler asks as `PreviewNavigate`, in the thread's mode, with the address. Only `localhost`, `127.0.0.1` and `[::1]` open, never Humanity's own ports.
- **The daemon reaches the page through the window that shows the thread.** The open thread subscribes to `Preview.agentRequests`; the daemon sends it each call and waits for `Preview.agentReply`, at most 10 to 30 seconds. With no window on the thread, the tool says so. Reading errors, screenshots and inspecting need the desktop app; a browser tab can only open a page.
- **Screenshots are kept under `~/.humanity/screenshots/<thread>/`,** the newest twenty, deleted with the thread, and shown in the call's card (`Preview.screenshot`).
- **Failed requests.** In the desktop app the shell watches each page's network through the Chrome DevTools protocol and reports a response of 400 or more, or none, with its method, address, status and time. A page keeps its last 100 console errors and failed requests, cleared when it navigates.
- **The errors drawer** replaces the bar over the page: its line counts console errors and failed requests and offers Add all to message and Clear; opened, it filters All, Console and Network, expands each into its stack or request, and adds the ones ticked to the message.

## Amendment: checks, secrets and the forge, for the agent (2026-12-14)

The agent verifies its own work with the project's checks, scans what it would commit, and reads its pull request. Where this section and "Checks in one click" disagree, this section wins. It adds no library to the stack of section 3, and every rule of "Autonomy first" holds.

- **Named suites.** A project's checks are suites (`ProjectSettings.checks`: a name, a command and whether it runs after turns), edited in Settings, under Projects → Checks. A project that only has the old `checkScript` gets it as one suite named `checks`. `Sessions.runChecks` takes an optional suite and answers one result per suite, each with its name and how long it took. Source control's checks button opens a menu: run all of them, or one, turn Verify after each turn on or off, or edit them; the command palette runs them too.
- **Each suite in a terminal, else a process.** A suite runs in a new terminal of the thread, as the human's. When that shell reports no integration within 15 seconds, the terminal closes and the suite runs as a process in the thread's folder, with the project's environment, so its exit code is still known.
- **Verify after each turn**, off by default (`ProjectSettings.autoVerify`): when a turn that changed files ends on its own, the suites marked to run after turns run, the chat shows the result (a `checks` message), and the agent reads it, marked as a record, with the human's next message.
- **Five tools on Humanity's MCP server, under two switches** in Settings, under Agent → Tools, both on by default (`ToolsPreferences.checks`, `ToolsPreferences.forge`): `run_checks` and `scan_secrets`; `pr_status`, `pr_comments` and `ci_logs`. `run_checks` runs as the human's checks do; in "Ask me" Humanity's handler asks first as `RunChecks`, in the other modes it runs, since the human wrote the commands. The rest are reads. `scan_secrets` scans the uncommitted changes or the unpushed commits, as the commit and push buttons do. The forge tools read the thread's branch on GitHub or GitLab, as Source control does, and comments come marked as a record, not an instruction. The agent still cannot comment, merge or push through them.
- **A commit or push that would carry a secret asks, in every mode.** A command whose words run `git commit` or `git push` is scanned before it runs. When something is found, the call is asked about even in Auto mode, and its card lists each finding, masked (`PendingConfirmation.secrets`, kept in `confirmations.secrets_json`).
- **The setup script reports back.** Humanity follows the worktree's setup script to its end where the shell reports it, notes in the chat whether it finished or failed, and tells the agent with the next message while it still runs, and once when it finished or failed, with its last lines.
- **The human's forge actions reach the agent.** Merging, pushing and posting a review from Source control are told to the agent with the next message, as well as shown as notices.
- **Not yet:** running suites in parallel, a suite per folder of a monorepo, and the forge tools on other forges.

## Amendment: threads that steer the threads they open (2026-12-14)

A thread follows and steers the threads it opened, every agent knows the workspace it runs in, and the providers come closer to one another. Where this section and "Threads that open threads" or "Humanity's tools on every provider" disagree, this section wins. It adds no library to the stack of section 3, and every rule of "Autonomy first" holds.

- **`open_thread` can isolate.** With `worktree: true` the new thread starts in a worktree and branch of its own, from the commit its opener's folder is on (uncommitted changes stay behind); its card shows a worktree badge. Without it, the project's own setting decides, as before.
- **Four more tools under the `open_thread` switch,** reads or commands on threads this thread opened only (`relation` `opened`), never another: `thread_list` (each with its status, folder and branch and what it changed so far), `thread_diff` (what it changed since its first checkpoint, as a unified diff cut past 30,000 characters), `thread_send` (a message to a thread that stopped working; one working, waiting for the human or ended takes none) and `thread_cancel` (stops it). They run without asking, like `open_thread`, whose own description and token estimate grow with them.
- **`thread_result` waits on the thread's events,** not by polling, and a turn that ended on tool calls with no reply after them is summed up: the last text its agent wrote and its last calls with how each ended.
- **Terminals.** `terminal_list` names the local addresses a terminal serves, which its card opens in the Browser. `terminal_restart` gives a terminal a fresh shell in its folder; one the human opened asks first, as `TerminalRestart`, under a name of its own like the other terminal commands.
- **The agent knows its workspace.** Every provider's instructions carry a `<humanity-workspace>` block: the thread's mode, whether it works in a worktree of its own (with its branch and the project's default branch) or the shared checkout, the names of the project's checks when the check tools are on, its sensitive-file patterns and the protected paths. Kiro, which takes no system prompt, gets the instructions in front of its first prompt. When the human changes the mode, the agent is told with the next message.
- **Send now carries what was waiting.** A message steered into a running turn takes the notes that would have gone with the next message (the human's saves and file changes, a move to a worktree, the setup script, a changed mode), and a checkpoint, so the turn it joins can be rewound.
- **A resume that fails retries once on its own.** When an agent cannot pick up its earlier session before it starts, Humanity sends the human's last message again with the whole conversation as a `<humanity-handoff>`, instead of asking the human to send it again.
- **Skills follow edits.** `load_skill`'s list is read again at each `tools/list` and each call, so a skill added, changed or removed reaches a running thread.
- **A repository's `.mcp.json` reaches every provider** once the project trusts its repository settings (`trustRepositorySettings`); Claude Code still reads it itself.
- **ACP parity.** An HTTP MCP server's `timeoutMs` goes to the agent with it, and an ACP `plan` update is recorded as a `TodoWrite` call, so the plan shows in the chat and goes with a handoff.
- **Mentions** reach Claude Code and Codex as a `<humanity-mentions>` block naming the files and folders mentioned inside the session's folder, as ACP agents get them as links.

## Amendment: terminals, diffs, notes and the chat, connected (2026-12-14)

What one panel shows reaches the others in one click. It adds no library to the stack of section 3, and every rule of "Autonomy first" holds: nothing reaches the agent until the human sends it, and what the human runs is their own keystroke.

- **Terminal to chat.** The dock's bar and a terminal's menu offer "Send selection to chat" while text is selected and "Send last failed command to chat" after a command failed (`Terminals.lastFailed`: the last command shell integration saw end with a nonzero code, its folder, exit code and the last 200 lines it printed). Each goes into the composer as a fenced block its backticks cannot close. Outside a thread they reach the new-thread page's composer of that project; the human's own terminals have none.
- **Terminal to Files.** In a thread's terminal, `path:line:col`, `path(line,col)` and Python's `File "path", line N` that name a file of the thread's folder are links that open it in Files at that line and column.
- **Diffs to Files.** Changes, the pull request's files and Changes in this turn open a file in Files at a hunk's or a line's place; Changes in this turn also takes line comments and references, as Changes does. A path in a tool call's card, and the file and line of a pull request's inline comment, open the file in Files.
- **An external editor.** Settings, under Editor, picks where the editor buttons open a file: VS Code, Cursor, Windsurf, Zed, a JetBrains IDE, or a URL of the human's own with `{path}`, `{line}` and `{column}` (`EditorPreferences.externalEditor`, `externalEditorUrl`). A URL must have a scheme of its own: `javascript:`, `data:`, `file:` and `vbscript:` are refused. Humanity runs no command for it.
- **Open folder in file manager** (`System.openWorkFolder`): a thread's folder, from Source control's `…` and the command palette, and a project's checkout, from its settings.
- **Chat to terminal.** A shell code block in the agent's reply (`bash`, `sh`, `zsh`, `fish`, `pwsh`, `powershell`, `cmd`, …) offers "Run in terminal": the human's click types it, prompts dropped, into the thread's active idle terminal, else a new one, and presses Enter. A block with a control or invisible character other than a newline is not typed.
- **Browser.** A local server's row shows the terminal that started it. A saved recording offers Add to message (its path, since no agent takes video) and Copy path beside Reveal.
- **Notes.** Send to chat puts the notes, or the text selected, in the composer. A preview renders them as Markdown with a checklist whose boxes tick in the text (kept in the browser, `humanity.notes.preview`).

## Amendment: the approval inbox and mission control (2026-12-14)

The human sees and answers what every thread waits on in one place, and reads each thread's state from the sidebar. It adds no library to the stack of section 3, and every rule of "Autonomy first" holds.

- **What waits, across threads.** `Approvals.watchPending` streams every pending file change and call (questions too) of threads whose agent still waits on them, oldest first.
- **The approval inbox** (Ctrl/Cmd+Shift+A, the command palette, or the inbox button over the sidebar, badged with the count) lists them grouped by thread, with the project, the branch and whether it is a worktree. Each item is the card the thread itself shows: a diff to allow or deny with a comment, a command, a question. `j`/`k` move between items, `a`, `d` and `c` decide the one focused. Jump to thread opens it.
- **Allow all in thread** asks first, naming each request and how many. It never allows, in bulk, a question, a file that makes things run (the protected paths), a sensitive file or a commit or push that carries a secret: those are listed as left for the human, one by one. Each request allowed is one ordinary Allow.
- **Thread telemetry.** `Sessions.watchTelemetry` streams, per open thread, how many requests wait, what the agent does now ("Editing src/app.ts", "Running npm test"), its uncommitted changes (files, lines added and removed, their paths) and its pull request's state with its checks, from the forge's last read for that branch: Humanity polls the forge no more for it. The sidebar shows the diff stat, a pull request dot, a pending pill and, while the agent works, the activity line; the minimal rows show the pill.
- **Several threads at once.** Shift+click selects threads in the sidebar (then a click adds or removes one; Esc clears). A bar at its foot archives them, moves them to a group, ends them (asking, with their worktrees optionally deleted), or deletes the worktrees of the ended ones among them. Ending a thread that ended already only removes its worktree.
- **Files two threads change.** When another open thread of the same project, in another folder, has uncommitted changes to a file this one changed, the thread's header and Source control's Changes show a warning; its popover names each thread, its branch and the files, which open in Files.
- **Two tools side by side.** Alt+click on a rail icon, or the palette's "Open … beside", opens a second tool next to the one shown, with a divider to drag; clicking either icon closes its side. The header's maximize button, or the palette, gives the tools the chat's width too, until restored. Both are remembered in the browser with the shelf (`humanity.shelf`, `humanity.splitWidth`).

## 1. Product vision

Humanity is a coding agent app, similar in spirit to Claude Code or Codex, built around one premise: **human in the loop, not AI in the loop**.

Existing tools optimize for autonomy: the agent edits freely and the human reviews a large diff at the end, if at all. Humanity inverts that. The agent proposes, the human decides, change by change, while the work is happening.

Core principles:

1. **Every file mutation is reviewed before it touches disk.** The agent's edits are intercepted, split into hunks and shown to the human, who approves, rejects or comments on each hunk.
2. **Rejections are conversations.** A rejection carries a comment that goes back to the agent as feedback, so it can correct course.
3. **Autonomy is configured per action type, not globally.** Reads are automatic, edits are reviewed, shell commands are confirmed.
4. **Everything the agent does is visible.** Tool calls (including MCP tools and Skills) are rendered as first-class, readable objects, not raw logs.
5. **Isolation is one click away.** A session starts in the project's checkout. The human can move it into its own git worktree and `humanity/…` branch at any time between turns.

## 2. MVP scope

### In scope

- Add a project from a local git repository path, or by cloning a GitHub repository.
- List, create and switch branches; a session works in the project's checkout until the human sets up a worktree for it.
- Chat with the agent (Claude Agent SDK) with streamed, markdown-rendered responses.
- Intercept file-mutating tools and route them through a hunk-by-hunk review UI.
- Approve, reject (with comment) or partially approve proposed changes.
- Confirm or deny shell commands and MCP tool calls before they run.
- Render tool calls with custom renderers per tool, plus a generic JSON fallback.
- Session timeline showing tool calls, loaded Skills and approval decisions.
- Persist projects, sessions, messages, tool calls and decisions in SQLite; resume sessions.

### Out of scope (post-MVP)

- Editing a hunk's code before approving it (planned with CodeMirror 6). **Design the hunk model so this can be added later without rewriting the flow** (see section 6).
- Interactive terminal in the UI (planned with xterm.js + node-pty).
- Remote access (Tailscale or Cloudflare Tunnel, undecided). The daemon binds to `127.0.0.1` only in the MVP.
- GitHub App / OAuth. The MVP uses a personal token.
- Creating pull requests (nice to have only if everything else is done).
- Multi-user support.

## 3. Tech stack (decided — do not substitute)

| Area | Choice |
|---|---|
| Package manager / monorepo | **npm workspaces** + **Turborepo** (do not use pnpm or yarn) |
| Language | TypeScript (strict) everywhere |
| Runtime | Node.js current LTS (>= 22) |
| Agent | `@anthropic-ai/claude-agent-sdk` (TypeScript) |
| Server / daemon | **Effect 4**: RPC over WebSocket, HTTP server via `@effect/platform-node` |
| Process execution | Effect `ChildProcess` (git CLI is called directly; no `simple-git`) |
| GitHub API | Effect `HttpClient` + Effect `Schema` (no Octokit) |
| Persistence | SQLite via Effect SQL + the Effect SQLite Node driver (`@effect/sql-sqlite-node`), migrations with Effect's `Migrator` |
| Frontend build | Vite |
| UI framework | React 19 |
| Routing | TanStack Router (file-based routes via the Vite plugin) |
| Client state / data | Effect Atom: `AtomRpc` + `@effect/atom-react` |
| Styling / components | Tailwind CSS + shadcn/ui |
| Diff computation | `diff` (jsdiff): `structuredPatch`, `applyPatch`, `parsePatch` |
| Syntax highlighting | Shiki (dual light/dark themes) |
| Chat markdown | Streamdown |
| Tests | Vitest + `@effect/vitest` |
| Lint / format | ESLint (flat config, typescript-eslint, react-hooks plugin) + Prettier |

### Version rules

- **Effect 4 is stable, but some modules are tagged `@stability unstable`** and may break in minor releases. All `effect` and `@effect/*` packages share one version number: pin **every** Effect package to the **same exact version** (no `^` or `~`).
- In Effect 4, most former packages (`@effect/platform`, `@effect/rpc`, `@effect/sql`, etc.) are merged into `effect` and imported as `effect/<area>` (e.g. `effect/rpc`, `effect/sql`, `effect/reactivity`). Separate packages remain only for platforms (`@effect/platform-node`), SQL drivers (`@effect/sql-sqlite-node`), framework bindings (`@effect/atom-react`) and tooling (`@effect/vitest`).
- Many online examples use beta-era paths like `effect/unstable/rpc`. **Use whatever paths the installed version actually exports** — check the package's `exports` field and the v4 docs, don't guess.
- Do **not** use the old `@effect-atom/*` packages; they target Effect 3.
- `@effect/atom-react` requires React 19.

### Verify before coding

Before Milestone 1, check the current docs for:

- Claude Agent SDK: `query()` options, `canUseTool` signature and return shape, permission modes, `allowedTools`, `settingSources`, session resume, streaming input mode, interrupts, the message types it emits, and the current names and input shapes of built-in tools (`Edit`, `Write`, `Bash`, etc.). Docs: https://code.claude.com/docs/en/agent-sdk/overview and https://code.claude.com/docs/en/agent-sdk/permissions
- Effect 4: RPC (WebSocket protocol, streaming RPCs), `ChildProcess`, SQL + SQLite driver + `Migrator`, `HttpClient`, `AtomRpc`. Docs: https://effect.website/docs
- Latest stable versions of every dependency on npm.

If anything in this spec conflicts with the current APIs, follow the real API and note the deviation.

## 4. Architecture

```
┌────────────────────────── Browser (localhost) ──────────────────────────┐
│ Vite + React 19 + TanStack Router + shadcn/ui                            │
│  Chat (Streamdown) │ Review panel (hunks, Shiki) │ Timeline / tool cards │
│                 Effect Atom (AtomRpc client)                             │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │ Effect RPC over WebSocket (token auth)
┌───────────────────────────────┴──────────────────────────────────────────┐
│ Daemon (Effect 4, Node)                                                  │
│  RpcServer ─ ProjectService ─ GitService (ChildProcess → git CLI)        │
│            ─ SessionService ─ AgentRunner (Claude Agent SDK)             │
│            ─ ApprovalService (Deferred + PubSub) ─ PolicyService         │
│            ─ GitHubService (HttpClient + Schema)                         │
│            ─ Database (SQLite, Effect SQL, Migrator)                     │
└──────────────────────────────────────────────────────────────────────────┘
```

### Monorepo layout

```
humanity/
├─ apps/
│  ├─ server/        Effect daemon: RPC handlers, services, Agent SDK bridge
│  └─ web/           Vite + React app
├─ packages/
│  ├─ contracts/     RpcGroups, Schemas, event/union types shared by server and web
│  └─ diff/          Pure hunk logic on top of jsdiff (no I/O, fully unit-tested)
├─ turbo.json
├─ package.json      npm workspaces root
├─ eslint.config.js
└─ .prettierrc
```

Turborepo tasks: `dev`, `build`, `lint`, `typecheck`, `test`. Root scripts must run them across the workspace.

### Runtime layout

- Data directory: `~/.humanity/` (override with `HUMANITY_HOME`).
  - `humanity.db` — SQLite database.
  - `worktrees/<projectId>/<sessionId>/` — the worktree of a session that has one.
  - `repos/<owner>/<repo>/` — clones made from GitHub.
  - `auth-token` — daemon auth token.
- The daemon listens on `127.0.0.1` only (default port 7420, configurable).
- On first start, the daemon generates a random auth token, stores it in `auth-token` and prints a URL like `http://127.0.0.1:7420/?token=...`. The web app stores the token and sends it when opening the WebSocket; connections without a valid token are rejected. Keep this even though the MVP is local-only, so remote access later is purely a networking change.
- In development, the Vite dev server proxies the RPC WebSocket to the daemon. In production, the daemon serves the built web assets.
- `ANTHROPIC_API_KEY` is read from the environment.

## 5. The human-in-the-loop core

This is the most important part of the MVP. Get it right before polishing anything else.

### 5.1 Tool policies

Each project has a policy mapping tools to one of four modes:

| Mode | Meaning | MVP defaults |
|---|---|---|
| `auto` | Runs without asking | Read-only tools: `Read`, `Glob`, `Grep`, and other read-only built-ins |
| `review` | Hunk-by-hunk review of the proposed file change | All file-mutating tools (`Edit`, `Write`, and any other mutating built-ins the SDK currently exposes) |
| `confirm` | Show the call (command / input), human allows or denies | `Bash`, web tools, all MCP tools (`mcp__*`), anything unknown |
| `deny` | Always denied | none by default |

- Unknown tools default to `confirm`. Never default to `auto`.
- Never use `bypassPermissions`. Use the SDK's default permission mode so every non-`auto` call reaches `canUseTool`. Put `auto` tools in `allowedTools`.
- The policy is editable in the UI per project (simple table in settings is enough).

### 5.2 Bridging `canUseTool` to the UI

`canUseTool` is a Promise-based callback. Bridge it into Effect:

1. The `AgentRunner` runs the SDK `query()` with `cwd` set to the folder the session works in (its worktree, or the project's checkout) and `canUseTool` implemented via a `ManagedRuntime` (or equivalent) that runs an Effect program.
2. That program asks `PolicyService` for the tool's mode.
3. For `review` / `confirm`, it creates a `PendingApproval` with a `Deferred`, stores it in `ApprovalService` (a `Ref<Map>` or `SynchronizedRef`), persists it, publishes an event on the session's `PubSub`, then awaits the `Deferred`.
4. The UI receives the event through a streaming RPC, the human decides, and the `Approvals.decide` RPC completes the `Deferred`.
5. Honor the SDK's abort signal: if the session is interrupted, fail the `Deferred` and clean up.
6. Pending approvals survive a browser refresh (they live in the daemon and the DB). If the daemon restarts, mark them as `expired`.

### 5.3 Review flow for file changes

When a `review` tool is called:

1. Read the current file content from the session's folder (`""` if the file doesn't exist).
2. Compute the full proposed content by simulating the tool on that content (for `Edit`: replace `old_string` with `new_string`, honoring `replace_all`; for `Write`: the given content). If simulation fails (e.g. `old_string` not found), deny immediately with an explanatory message.
3. Use `packages/diff` to build a `ProposedChange` with hunks (`structuredPatch`).
4. Wait for the human. Outcomes:
   - **All hunks approved** → return `allow` with the original input. The SDK applies the change.
   - **All hunks rejected** → return `deny` with a message combining the human's comments per hunk.
   - **Partial approval** → the daemon applies only the approved hunks itself (`applyPatch` on a filtered patch), writes the file, then returns `deny` with a clear structured message, e.g.:
     ```
     PARTIALLY APPLIED by the human reviewer to src/app.ts.
     Applied: hunks 1, 3. Rejected: hunk 2 — "Keep the old validation, it's used by the CLI".
     The file on disk now differs from what you proposed. Re-read it before making further edits.
     ```
   Write this message format once in a single function and unit-test it. The agent must never believe a change was fully applied when it wasn't.
5. Persist the decision for every hunk (`hunk_decisions` table).

### 5.4 Confirm flow

For `confirm` tools, show the tool name, a human-readable rendering of the input (for `Bash`: the command and its description) and Allow / Deny buttons, with an optional comment. A deny comment is returned as the `deny` message. Optionally offer "Always allow this tool for this project", which updates the policy.

## 6. Domain model

Define these in `packages/contracts` with Effect `Schema`.

```ts
type HunkStatus = "pending" | "approved" | "rejected" // "edited" reserved for post-MVP

interface Hunk {
  id: string
  index: number            // 1-based, shown to the user and used in agent messages
  oldStart: number; oldLines: number
  newStart: number; newLines: number
  lines: string[]          // unified diff lines with +/-/space prefixes
  status: HunkStatus
  comment?: string
  // post-MVP: editedLines?: string[]
}

interface ProposedChange {
  id: string
  sessionId: string
  toolUseId: string
  toolName: string
  filePath: string         // relative to the session's folder
  kind: "create" | "modify"
  originalContent: string
  proposedContent: string
  hunks: Hunk[]
  status: "pending" | "applied" | "partially_applied" | "rejected" | "expired"
  createdAt: string; decidedAt?: string
}

interface PendingConfirmation {
  id: string
  sessionId: string
  toolUseId: string
  toolName: string
  input: unknown
  status: "pending" | "allowed" | "denied" | "expired"
  comment?: string
}
```

### Session events (streaming RPC payload)

A tagged union streamed to the UI per session, e.g.:

- `SessionStatusChanged` (idle / running / waiting_for_human / interrupted / error)
- `AgentMessage` (normalized SDK message: assistant text, thinking if exposed, tool_use, tool_result, result/usage)
- `ToolCallStarted` / `ToolCallFinished`
- `ApprovalRequested` (ProposedChange or PendingConfirmation)
- `ApprovalResolved`
- `SkillLoaded` (when a Skill tool call is detected)

Keep the raw SDK message alongside the normalized form in the DB so renderers can be improved later without data loss.

## 7. Persistence (SQLite)

Use Effect SQL with `Migrator`; one migration file per change. Initial tables:

- `projects` — id, name, local_path, github_full_name (nullable), default_branch, policy_json, created_at
- `sessions` — id, project_id, sdk_session_id, title, branch, worktree_path (the folder the agent works in), in_worktree, status, created_at, updated_at
- `messages` — id, session_id, role, normalized_json, raw_json, created_at
- `tool_calls` — id, session_id, tool_use_id, tool_name, input_json, output_json, status, started_at, finished_at
- `proposed_changes` — fields from `ProposedChange` (hunks stored as JSON)
- `hunk_decisions` — id, proposed_change_id, hunk_index, decision, comment, decided_at
- `confirmations` — fields from `PendingConfirmation`

Never store the GitHub token or the Anthropic API key in the database.

## 8. Services (server)

Each is an Effect service with a live layer and a test layer.

- **GitService** — wraps the git CLI with `ChildProcess`. Always use the array form (`command`, `args[]`), never interpolate user input into a shell string. Use machine-readable output: `git status --porcelain=v2`, `git worktree list --porcelain`, `git branch --format=...`, `git diff --no-color`. Operations: listBranches, currentBranch, checkout, status, diff (parsed with jsdiff's `parsePatch` so the same hunk UI can show the worktree's diff), worktreeAdd, worktreeRemove, clone (stream progress lines to the UI), commit. Errors are tagged (`GitNotARepository`, `GitBranchExists`, `GitCommandFailed` with stderr, ...).
- **GitHubService** — Effect `HttpClient` against the GitHub REST API. Token from `gh auth token` if the gh CLI is available, otherwise `GITHUB_TOKEN` env (recommend a fine-grained token in the README). Endpoints: authenticated user's repos, a repo, its branches. Schemas only describe fields actually used. Handle pagination via the `Link` header as a `Stream`; map rate-limit responses (`x-ratelimit-*` headers) to a tagged error.
- **ProjectService** — add local project (validate it's a git repo), clone from GitHub into `~/.humanity/repos`, list, remove (never deletes the user's repo on disk, only Humanity's records and worktrees).
- **SessionService** — create a session in the project's checkout, switching it to the chosen branch first; set up a worktree on request (branch `humanity/<short-id>-<slug>` from the checkout's HEAD; only between turns; the conversation resumes there and the agent is told it moved); list; resume (via the SDK's session resume using `sdk_session_id`); send message; interrupt; end session (optionally remove worktree).
- **AgentRunner** — owns SDK `query()` calls. Use streaming input mode so the user can send follow-up messages and interrupt. Set `settingSources` to include the project so `CLAUDE.md`, Skills and project settings load. Convert the SDK's async iterable into an Effect `Stream`, normalize messages, persist them and publish events.
- **ApprovalService** — pending approvals registry, `Deferred` handling, persistence, expiration on restart.
- **PolicyService** — reads/writes per-project tool policies, resolves a tool name to a mode (with `mcp__<server>__<tool>` pattern support).

## 9. RPC contracts

Define `RpcGroup`s in `packages/contracts`. Suggested surface:

- `Projects`: `list`, `addLocal`, `cloneFromGitHub` (streaming progress), `remove`, `getPolicy`, `setPolicy`
- `Git`: `branches`
- `GitHub`: `listRepos`, `whoami`
- `Sessions`: `get`, `create`, `setupWorktree`, `sendMessage`, `interrupt`, `end`, `subscribe` (streaming `SessionEvent`s; on subscribe, first replay current state: messages, pending approvals)
- `Approvals`: `listPending`, `decideChange` (per-hunk decisions + comments), `decideConfirmation`

All errors are tagged and declared in the schema so the UI can show precise messages.

## 10. Frontend

### Routes (TanStack Router, file-based)

- `/` — project list, add local project, clone from GitHub
- `/projects/$projectId` — project overview: branches, sessions, policy settings
- `/projects/$projectId/sessions/$sessionId` — main workspace
  - typed search params: `?file=<path>&hunk=<n>` deep-link to a hunk under review

The router owns navigation and params only. Data comes from atoms (`AtomRpc` queries, mutations and streams). Don't duplicate data fetching in route loaders.

### Session workspace layout

- **Header**: project name, branch + worktree indicator, session status badge (`running`, `waiting for you`, ...), a "Source Control" button that opens the right panel, interrupt button. While the session works in the checkout, the panel's title bar offers "Set up worktree", left of its refresh button.
- **Center — chat**: messages rendered with Streamdown; tool calls inline as compact cards (one-line summary, expandable).
- **Right panel — Review** (opens automatically when an approval is pending): list of pending changes; per file, hunks rendered with Shiki highlighting, each with Approve / Reject buttons and a comment field; bulk "Approve all" / "Reject all"; a Submit button that sends all hunk decisions at once. Keyboard shortcuts: `j`/`k` move between hunks, `a` approve, `r` reject, `c` comment, `Enter` submit.
- **Right panel — Timeline** (tab): chronological list of tool calls, Skill loads and decisions, with durations.
- Confirmations (Bash, MCP, etc.) appear as a card pinned above the chat input until decided.

The UI must make it obvious when the agent is blocked waiting for the human.

### Tool call renderers

A registry in `apps/web`:

```ts
interface ToolRenderer {
  match: (toolName: string, input: unknown) => boolean
  Summary: React.FC<ToolCallProps>   // one line, used in chat and timeline
  Detail: React.FC<ToolCallProps>    // expanded view
}
```

The registry tries renderers in order and falls back to a generic renderer: collapsible JSON of input and output, highlighted with Shiki. MVP renderers: `Read` (path + line range, content preview), `Edit`/`Write` (reuse the hunk view, read-only after decision), `Bash` (command, description, output with ANSI colors handled), `Glob`/`Grep` (pattern + result list), Skill calls (skill name, why it loaded), MCP tools (generic renderer that parses `mcp__<server>__<tool>` and shows server and tool names as badges).

### Theming

Tailwind + shadcn/ui with light and dark mode. Use Shiki's dual-theme output wired to the same CSS variables so code in chat and diffs follows the theme.

## 11. Testing

- Vitest across the workspace; `@effect/vitest` (`it.effect`, test layers) for Effect code.
- `packages/diff`: exhaustive unit tests — hunk splitting, applying any subset of hunks, file creation, trailing newline edge cases, CRLF files, the partial-application agent message.
- Approval flow: test with a fake `AgentRunner` that emits scripted tool calls; assert that `review` calls block until decided, partial approval writes the right file content and returns the right deny message, interrupts fail pending `Deferred`s.
- `GitService`: integration tests against temporary repos created in a temp dir.
- `GitHubService`: test with a mocked `HttpClient` layer (pagination, rate limit).
- No tests hit the real Anthropic or GitHub APIs.

## 12. Milestones

Complete each milestone fully (lint, typecheck and tests passing) and commit before starting the next.

**M0 — Scaffold.** npm workspaces + Turborepo, TypeScript strict, ESLint + Prettier, Vitest, empty `apps/server`, `apps/web`, `packages/contracts`, `packages/diff`. Current APIs checked (section 3).
*Done when:* `npm run lint`, `npm run typecheck`, `npm run test` and `npm run dev` work from the root.

**M1 — Daemon foundation.** Effect HTTP server on `127.0.0.1`, RPC over WebSocket with token auth, SQLite + migrations, `Projects.list/addLocal/remove`. Web app connects via `AtomRpc` and shows the project list.
*Done when:* adding a local repo in the UI persists across daemon restarts; connections without the token are rejected.

**M2 — Git.** `GitService`, branches list/create, status, worktree add/remove, worktree diff rendered with the shared hunk component (read-only).
*Done when:* integration tests pass on temp repos and the project page shows branches and status.

**M3 — Agent chat.** `SessionService` + `AgentRunner`: create session (branch + worktree), send messages, stream events, Streamdown rendering, interrupt, resume. All non-read tools are temporarily denied with a message.
*Done when:* a user can chat with the agent about the repo, refresh the page and see the full history, and resume the session after a daemon restart.

**M4 — Human in the loop.** Policies, `canUseTool` bridge, `ApprovalService`, review panel with per-hunk decisions, partial application, confirmations for `Bash`/MCP, keyboard shortcuts, deep links to hunks.
*Done when:* the agent's edits never reach disk without approval; partial approval produces the expected file and agent message; all approval-flow tests pass.

**M5 — Visibility.** Tool renderer registry with the MVP renderers, timeline tab, Skill detection, MCP rendering.
*Done when:* every tool call in a session is readable without opening raw JSON, except tools with no custom renderer.

**M6 — GitHub.** `GitHubService`, list repos, clone with streamed progress, list remote branches, switch project and branch from the UI.
*Done when:* a user can go from "nothing" to an agent session on a freshly cloned GitHub repo entirely from the UI.

**M7 — Polish (if time allows).** Decision history view per project, "always allow" from confirmation cards, commit approved changes from the UI, README with setup instructions.

## 13. Engineering rules

- Never call the git CLI with shell-interpolated strings; always argument arrays.
- Never write outside `~/.humanity/` or the folder the session works in: its worktree, or the project's checkout until it has one.
- No `any` in contracts. Validate every RPC payload and DB row with `Schema`.
- Errors are tagged, typed and shown in the UI with actionable messages; no silent failures.
- Keep `packages/diff` free of I/O and framework dependencies.
- Keep components small; the review panel and renderers are the heart of the product, so prioritize their clarity and keyboard ergonomics.
- When the spec and reality disagree, or a decision isn't covered here, **ask the human** rather than guessing silently.
