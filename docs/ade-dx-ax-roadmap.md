# Humanity ADE — DX & AX Implementation Specification

> **For the implementing AI agent:** Read this document and `CLAUDE.MD` in full before writing code. Work **one milestone at a time**, in order. Every milestone must pass `npm run lint`, `npm run typecheck`, `npm run test`, and — for every UI-facing feature — **produce realistic mock-data screenshots of the feature view for human visual review** before the milestone is marked complete.

---

## 0. Hard Rules & Non-Goals

### Repository Invariants (from `CLAUDE.MD` & `docs/spec.md`)
1. **Package manager:** Use `npm` only. Never `pnpm` or `yarn`.
2. **Exact Effect pinning:** Pin every `effect` and `@effect/*` package to the exact same installed version. Never invent `effect/unstable/*` imports without verifying exports.
3. **Safe process execution:** Call `git` (and all CLIs) with argument arrays only — never shell-interpolated strings.
4. **Permission model invariant:** Never use `bypassPermissions` (Claude Code), `approvalPolicy: "never"` (Codex), or `autopilot: "on"` (Kiro). Every non-read call must reach Humanity's own permission check.
5. **Disk confinement:** Never write outside `~/.humanity/` (`HUMANITY_HOME`) or the active session's folder (`worktreePath`). Never copy files into other CLIs' config folders.
6. **Zero secrets in DB:** Never store API keys, OAuth tokens, or env values in SQLite.
7. **Thin Electron shell:** Keep `apps/desktop` strictly a minimal shell/bridge with no domain logic or RPC handlers.
8. **MCP token budget hygiene:** Every new tool category added to `HumanityMcp` must have an opt-out toggle in `ToolsPreferences` (`packages/contracts/src/domain/Preferences.ts`) and an accurate token estimate in `HUMANITY_TOOL_TOKENS` (Settings → Agent → Tools).
9. **Verification gate:** Before finishing any milestone, `npm run lint`, `npm run typecheck`, and `npm run test` must all pass cleanly.

### Explicit Non-Goals (Out of Scope)
- **Do NOT build a `humanity` CLI binary, `humanity://` deep-link protocol handler, or OS system tray.** Those are intentionally excluded from this roadmap.
- **Do NOT add telemetry, analytics, or remote cloud services.** Humanity stays 100% local-first.

---

## 1. Mandatory Visual Verification & Mock-Data Screenshot Protocol

> **CRITICAL REQUIREMENT:** For **every** UI-facing feature in this specification, the implementing agent **MUST** render the feature view populated with rich, realistic **mock data** and capture screenshots so the human can visually inspect layout, hierarchy, density, states, and edge cases before accepting the milestone.

### Rules for Capturing Feature Screenshots
1. **Always populate with realistic mock data** (never screenshot an empty panel or skeleton loader unless specifically demonstrating an empty state alongside the populated state):
   - Use realistic project names, git branches, file trees, multi-hunk diffs, tool calls, console/network errors, pending approvals, PR comments, and sidebar thread telemetry.
   - Never rely on live Anthropic, OpenAI, Kiro, Antigravity, GitHub, or GitLab credentials to produce screenshots.
2. **Keep production code clean:**
   - Drive mock data via Playwright RPC/WebSocket mocking (or an isolated dev/test fixture harness in `apps/web/test/` or a dedicated screenshot script) rather than leaving hardcoded mock branches inside production components.
3. **Capture standards:**
   - Viewport: `1440x900` (desktop default). Capture `1920x1080` as well for dense multi-pane views (split shelf, side-by-side diff, approval inbox).
   - Capture in the default dark theme (and light theme for major new surfaces like the Approval Inbox, Shortcuts Cheatsheet, and Split Diff).
   - Wait for fonts, syntax highlighting (Shiki), Mermaid diagrams, and layout animations to settle before capturing.
   - Ensure zero console errors and zero uncaught page errors during capture.
4. **Output location & reporting:**
   - Save screenshots to `docs/screenshots/ade-roadmap/m<milestone>-<slug>.png` (e.g. `docs/screenshots/ade-roadmap/m2-browser-errors-drawer.png`).
   - At the end of each milestone, include a **Visual Verification Table** in your final summary listing every screenshot file path, what mock state it shows, and any visual trade-offs for the human to review.
   - If a milestone is strictly backend/AX with no direct new UI surface, still capture the UI representation of the new agent tool calls (e.g., rendered `ToolCallCard` in chat transcript and the new toggle in `Settings → Tools`) populated with mock transcript events.

---

## Milestone 1: Quick Wins, State Persistence & Safety Hardening

**Goal:** Eliminate immediate DX data-loss bugs, shortcut collisions, provider silent drops, and permission leaks before layering new capabilities.

### 1.1 Persist Unsent Drafts Across Thread Switches
- **Problem:** `apps/web/src/routes/projects.$projectId.sessions.$sessionId.tsx` mounts `<Workspace key={view.session.id} />`, wiping local state in `PromptBox.tsx` (unsent text + attachments), `PrimaryAction.tsx` (`CommitBar` message + unchecked files), and `OpenPullRequestPage.tsx` (draft PR title/body) whenever the user switches threads.
- **Implementation:**
  - Create per-session draft atoms (keyed by `sessionId`) for:
    1. Composer draft (`text`, `attachments`) in `apps/web/src/features/chat/`
    2. Commit draft (`message`, `excludedPaths`) in `apps/web/src/features/session/panel/`
    3. PR creation draft (`title`, `body`, `baseBranch`, `isDraft`) in `apps/web/src/features/session/panel/`
  - Clear each draft upon successful send/commit/PR creation or thread deletion.

### 1.2 Keep `BrowserView` Mounted Across Shelf Tab Switches
- **Problem:** `apps/web/src/features/session/panel/SessionPanel.tsx` conditionally unmounts `<BrowserView>` when switching shelf tools, destroying `<webview>` SPA state, resetting console errors, aborting screen recordings, and disabling automatic before/after turn screenshots.
- **Implementation:**
  - Once `BrowserView` has been opened for a session (or has an active server/recording/pageShots subscription), keep it mounted in the DOM and toggle visibility via CSS (`hidden` / `inert`) instead of unmounting.
  - Ensure `before/after` turn screenshots and console error tracking continue while the user views Files or Source Control.

### 1.3 Keyboard, Shortcut & Label Fixes
- **Terminal `Ctrl+B` collision:** Guard the `Mod+B` handler in `apps/web/src/components/ui/sidebar.tsx` with `insideTerminal(event.target)` so tmux prefix keys work inside xterm.
- **`ConfirmationCard` keyboard triage:** Enable `shortcuts` (`a` allow, `d` deny, `c` comment) on `apps/web/src/features/review/ConfirmationCard.tsx` to match `ChangeCard.tsx`.
- **Terminal close button clarity:** Fix the `X` toolbar button in `apps/web/src/features/terminal/TerminalDock.tsx` — update label/tooltip to `"Close all terminals"` (or split into explicit close-active vs close-all actions).

### 1.4 Security & Permission Hardening
- **Enforce `protectedPath` in `auto` mode:** In `apps/server/src/services/SessionService.ts`, stop silently bypassing `protectedPath` checks (`.git/`, `.husky/`, `.mcp.json`, `.claude/`, `.codex/`, `.kiro/`, `.gemini/`, `.vscode/`, `.idea/`) when `autonomy === "auto"`. Downgrade protected-path mutations to `"review"` even in `auto` mode, with a clear callout badge on the approval card explaining *why* it asked despite Auto mode.
- **Separate Terminal MCP permission identity from `Bash`:** In `apps/server/src/terminal/agentTools.ts` and `packages/contracts/src/domain/Policy.ts`, stop masquerading `terminal_send`, `terminal_open(command)`, and `terminal_close` (human terminal) as `toolName: "Bash"` with synthetic `terminal-...` IDs. Give them distinct permission identities (e.g., `TerminalSend`, `TerminalOpen`, `TerminalClose` or `mcp__humanity__terminal_*`) so `"Always allow Bash"` never silently permits unsupervised typing into or closing human terminals, and ensure `DecisionRepo` records match the real `toolUseId`.

### 1.5 Provider & Terminal Bug Fixes
- **PDF trait parity:** Set `refusesPdfs: true` for Kiro and Antigravity in `apps/server/src/agent/providerTraits.ts` so the UI refuses PDFs cleanly up front instead of silently dropping them in `AcpRunner.ts`.
- **Eliminate 10s `terminal_open` stall on `cmd`/WSL:** In `apps/server/src/terminal/agentTools.ts`, inspect shell capability/integration support before waiting `OPEN_READY_MS = 10_000ms`. When a shell does not support OSC integration (`cmd`, WSL, or shell integration disabled), use a short readiness grace window (e.g., first prompt/output settle up to `1_500ms`) instead of always stalling 10s.

### Required Mock-Data Screenshots (Milestone 1)
- `m1-protected-path-auto-review.png`: Thread in **Auto mode** showing a pending `ChangeCard` / `ConfirmationCard` for an edit to `.github/` or `.mcp.json` with the new protected-path callout badge and keyboard shortcut hints (`a` / `d` / `c`).
- `m1-terminal-permission-card.png`: Pending `ConfirmationCard` for a `terminal_send` / `terminal_close` call showing its distinct terminal permission identity (not `Bash`) and active shortcut hints.
- `m1-draft-persistence-indicator.png`: Thread with a restored draft in `PromptBox` and `CommitBar` (plus preserved Browser error badge while viewing `Source control`).

---

## Milestone 2: Agent Browser & Visual Verification Tools (`preview_*`) + Expandable Errors Drawer

**Goal:** Close the UI verification loop for agents by exposing Humanity's existing preview/CDP/error/screenshot infrastructure through `HumanityMcp`, and upgrade the browser console errors UI for developers.

### 2.1 Contracts & Preferences
- Add `preview: boolean` (default `true`) to `ToolsPreferences` in `packages/contracts/src/domain/Preferences.ts` and add its estimated token cost to `HUMANITY_TOOL_TOKENS`.
- Extend `packages/contracts/src/domain/PageErrors.ts` to capture both **console errors** and **failed network requests** (`status >= 400` or network failure: method, URL, status, timing, error text), capped in a ring buffer (e.g., 100 entries).
- Define request/response schemas in `packages/contracts/src/domain/Preview.ts` and `packages/contracts/src/rpc/Preview.ts` for daemon-to-browser-client preview tool execution (bridging the daemon's MCP call to the active Electron `<webview>` / web preview session cleanly, with graceful error messages when no preview window is open).

### 2.2 Desktop & Web Preview Bridge
- In `apps/desktop/src/preview.ts` and `apps/desktop/src/preload.ts`, add minimal CDP-backed helpers (still verifying `guest.hostWebContents === event.sender` and `previewTarget` loopback-only rules):
  - Network error listener (`Network.enable` -> `Network.responseReceived` with `status >= 400` and `Network.loadingFailed`).
  - Targeted screenshot capture (viewport or full-page PNG, returned as base64/temp attachment inside `~/.humanity/`).
  - Controlled navigation (`navigate` validated against `previewTarget` — localhost/loopback only, never Humanity's own daemon ports) and bounded DOM inspection (reuse `capture.ts` logic for selector query / accessibility tree summary / computed styles).

### 2.3 Humanity MCP Tools (`apps/server/src/mcp/HumanityMcp.ts`)
Add 5 tools gated by `preferences.tools.preview`:
1. `preview_list_servers` (`readOnlyHint: true`, auto-allowed): Lists local HTTP servers discovered by `PreviewService` (URL, port, process name, owning terminal ordinal/label, whether running in this thread).
2. `preview_navigate` (`readOnlyHint: false`): Opens/navigates the thread's Browser tab to a validated localhost URL (auto-allowed for loopback URLs belonging to the session's servers; asks in `ask` mode for other URLs).
3. `preview_console_errors` (`readOnlyHint: true`, auto-allowed): Returns recent console errors and failed HTTP network requests with timestamps, stacks, and URLs, plus optional `since` cursor or `clear` filter.
4. `preview_screenshot` (`readOnlyHint: true`, auto-allowed): Captures the current preview viewport (optional `selector` or `fullPage`) and returns an MCP image content block (plus file path inside `~/.humanity/`) so multimodal agents can visually inspect their UI.
5. `preview_inspect` (`readOnlyHint: true`, auto-allowed): Queries a CSS selector or summarizes visible interactive elements / text / React component source & bounding boxes in the active preview page.

### 2.4 Web UI: Expandable Console & Network Errors Drawer + Tool Renderers
- Upgrade the opaque error count banner in `apps/web/src/features/browser/BrowserView.tsx` into an **expandable drawer/popover**:
  - Tabs or filter pills: `All`, `Console`, `Network (4xx/5xx)`.
  - Expandable stack traces & request details, clear button, and per-item checkboxes + **"Add selected to message"** / **"Add all to message"**.
- Add dedicated `ToolCallCard` renderers in `apps/web/src/features/tools/renderers/` for `preview_*` tools (inline thumbnail preview for `preview_screenshot`, formatted error badge list for `preview_console_errors`, clickable URL for `preview_navigate`).
- Add the **Browser preview tools** toggle with token estimate to `apps/web/src/features/settings/ToolsSettings.tsx`.

### Required Mock-Data Screenshots (Milestone 2)
- `m2-browser-errors-drawer.png`: `BrowserView` open to a mock local app with the **Expandable Console & Network Errors Drawer** expanded, showing mock console stack traces + HTTP 500/404 network failures with checkboxes and *"Add selected to message"*.
- `m2-preview-tool-cards.png`: Chat transcript showing an agent turn using `preview_list_servers`, `preview_navigate`, `preview_console_errors`, and `preview_screenshot` (rendering the inline screenshot thumbnail in `ToolCallCard`).
- `m2-settings-tools-preview.png`: `Settings → Agent → Tools` showing the new Browser preview tools toggle with its token cost estimate.

---

## Milestone 3: Verification Loops (`run_checks`, `scan_secrets`) & Forge/PR Agent Tools

**Goal:** Let agents run Humanity's configured project checks, self-scan for secrets, wait cleanly for worktree setup, and inspect PR/CI/review feedback on their own branch.

### 3.1 Named Check Suites, `run_checks` MCP Tool & Auto-Verify Loop
- **Contracts (`packages/contracts/src/domain/Project.ts`, `Checks.ts`):**
  - Keep backwards compatibility with `checkScript: string`, and add optional structured `checks: ReadonlyArray<{ name: string; command: string; autoRun?: boolean }>` (e.g., `typecheck`, `lint`, `test`) plus a per-thread or per-project **"Auto-run checks after agent turn"** toggle.
- **Execution (`apps/server/src/services/sessionScripts.ts`):**
  - Support running a single named suite or all suites, with both terminal-backed execution and a clean `ChildProcess` fallback when shell integration is unavailable (`cmd`/WSL) so results are never stuck as `"untracked"`.
- **MCP Tool (`run_checks`):**
  - Expose `run_checks({ suite?: string })` in `HumanityMcp.ts` (gated by a `ToolsPreferences.checks` toggle). Routes through Humanity's permission check in `ask` mode (auto-allowed in `accept_edits`/`auto` for project-configured checks only). Returns structured pass/fail status, duration, exit code, and tail output.
- **Auto-verify after turn:** When enabled on a thread, automatically execute auto-run check suites after an agent finishes editing files; show compact inline check status on the turn and offer one-click (or optional automatic) send-back on failure.

### 3.2 Secret Scanning for Agent Workflows (`scan_secrets`)
- Expose `scan_secrets({ scope?: "uncommitted" | "unpushed" })` via `HumanityMcp.ts` (`readOnlyHint: true`, auto-allowed) backed by `apps/server/src/services/secretScan.ts`.
- Intercept agent `Bash` / terminal commands matching `git commit` or `git push` in `SessionService.ts`: run `scanUncommitted` / `scanUnpushed` before execution and downgrade to a confirmation card (or deny with findings) if secrets are detected, matching the UI commit/push gate.

### 3.3 Worktree `setupScript` Readiness & Status Injection
- In `apps/server/src/services/SessionService.ts`, track setup script lifecycle (`running` | `succeeded` | `failed` + exit code + output tail) using `TerminalService` shell integration / `ChildProcess`.
- If a thread's first turn starts while setup is still running, either wait (with a visible status note in the UI) or inject a clear `<humanity-setup>` context note with the setup terminal ID and status; if setup failed, inject the failure output so the agent doesn't debug phantom missing-dependency errors.

### 3.4 Forge, PR & CI Context MCP Tools (`pr_status`, `pr_comments`, `ci_logs`)
- Add read-only MCP tools (gated by `ToolsPreferences.forge`, default `true`) backed by `ForgeSync` and `PullRequestService`:
  - `pr_status`: Returns current branch's PR/MR number, state, draft flag, base branch, mergeability, approval state, and summary of CI checks.
  - `pr_comments`: Lists PR/MR review threads and general comments (file, line, author, resolved state, body).
  - `ci_logs({ check_name?: string })`: Fetches failing CI job log tail (bounded to safe character budget) for the current branch's PR/commit.
- **Agent notifications on human forge actions:** In `apps/server/src/services/PullRequestService.ts`, populate the `agent` text field in `sessions.tell()` when the human merges the PR, pushes commits, or posts a review so the agent stays aware of branch state.

### 3.5 Web UI Updates
- Update `ProjectOptions.tsx` to configure named check suites and auto-verify default.
- Update `ChecksBar.tsx` / `ChecksButton.tsx` to pick a specific check suite or "Run all", plus show auto-verify toggle.
- Add `ToolCallCard` renderers for `run_checks`, `scan_secrets`, `pr_status`, `pr_comments`, and `ci_logs`.

### Required Mock-Data Screenshots (Milestone 3)
- `m3-project-checks-settings.png`: `Settings → Projects` showing configured named check suites (`typecheck`, `lint`, `test`) and the auto-verify toggle.
- `m3-checks-bar-and-turn.png`: Active thread showing `ChecksBar` with named suites (e.g., `typecheck` passed, `lint` passed, `test` failed) and an agent turn rendering `run_checks`, `pr_status`, and `ci_logs` tool cards with realistic mock output.
- `m3-agent-secret-gate.png`: Approval/warning card triggered when an agent tries to run `git commit` while a mock API key is present in the working tree diff.

---

## Milestone 4: Multi-Agent Coordination v2, Workspace Context & Provider Parity

**Goal:** Make multi-thread delegation safe and two-way, give agents clear upfront context about their environment, fix steering/resume gaps, and close provider parity bugs.

### 4.1 Upgrade `open_thread` & `thread_result` + Add Thread Control Tools
- **Worktree isolation parameter:** Add `worktree?: boolean` to `OpenThreadRequest` (`apps/server/src/mcp/HumanityMcp.ts`). When `true`, create the child thread in its own fresh git worktree/branch immediately instead of sharing the parent checkout.
- **New parent-to-child MCP tools** (all scoped strictly to threads opened by the current parent, gated under `ToolsPreferences.openThread`):
  - `thread_list`: Lists opened child threads with ID, title, provider/model, status, worktree/branch, and diff summary (`+N -M`, file count).
  - `thread_send({ thread_id, prompt })`: Sends a follow-up prompt to an idle opened child thread.
  - `thread_diff({ thread_id })`: Returns changed files and bounded unified diff from the child thread's worktree.
  - `thread_cancel({ thread_id })`: Interrupts a running child thread.
- **Fix `thread_result`:**
  - Fix `apps/server/src/agent/threadResult.ts` so if a child's final turn ended on tool calls with no trailing text, it synthesizes a clear summary of the last assistant message + tool outcomes instead of falsely reporting *"has not replied yet"*.
  - Replace the 1s SQLite polling loop in `apps/server/src/services/SessionService.ts` with a reactive subscription to `SessionEvents` (keeping the 30m ceiling).

### 4.2 Upfront Workspace Context & Terminal Tool Polish
- **Richer dynamic system instructions (`apps/server/src/agent/instructions.ts`):**
  - Inject concise, structured environment context: current autonomy mode (`ask` / `accept_edits` / `auto`), whether running in an isolated worktree (with branch + base branch) or shared checkout, configured check suite names, and active sensitive/protected path rules.
  - When `SessionService.setAutonomy` changes mode mid-session, queue an `agentNote` informing the agent of the new autonomy mode.
- **Terminal MCP polish (`apps/server/src/terminal/agentTools.ts`):**
  - Include detected `terminal.urls` in `terminal_list` output.
  - Add `terminal_restart({ terminal })` backed by `TerminalService.restart` (permission-gated if human-opened).

### 4.3 Mid-Turn Steering, Skills Refresh & Provider Parity
- **Fix `sendQueuedNow` steering (`apps/server/src/services/SessionService.ts`):** Ensure steered messages flush pending `humanEdits`, `humanChanges`, `agentNotes`, and `relocated` notices AND capture a checkpoint before delivery so steered turns remain cleanly rewindable.
- **Auto-retry on resume fallback:** When resuming a session fails before `initSeen` (`SessionService.ts`), automatically retry the failed prompt once using the generated `<humanity-handoff>` instead of forcing the human to manually re-send.
- **Dynamic skill catalog:** Refresh `skillsForThread` when skills are added/edited/removed and expose `tools: { listChanged: true }` + emit MCP `notifications/tools/list_changed` when supported, or rebuild the tool list on the next `tools/list` call.
- **Project `.mcp.json` parity:** Include enabled project `.mcp.json` servers in `ExtensionsService.forAgent` for non-Claude providers (`Codex`, `Kiro`, `Antigravity`) respecting `trustRepositorySettings`.
- **ACP / Provider parity fixes:**
  - Send `systemPromptAppend` on Kiro (`apps/server/src/kiro/Kiro.ts`) via its supported prompt/instruction channel.
  - Forward `timeoutMs` on ACP HTTP MCP servers (`apps/server/src/agent/AcpRunner.ts`).
  - Handle ACP `plan` session update notifications in `AcpRunner.ts` so `latestPlan()` captures plans across handoffs.
  - Pass structured `@mentions` context cleanly in `AgentRunnerLive.ts` and `CodexRunner.ts` (not just ACP).

### Required Mock-Data Screenshots (Milestone 4)
- `m4-multi-thread-tools.png`: Parent thread transcript displaying `open_thread` (with `worktree: true` badge), `thread_list`, `thread_diff`, and `thread_result` tool cards with clickable child thread links.
- `m4-terminal-list-urls.png`: Transcript showing `terminal_list` tool card displaying detected `localhost` URLs (clickable into Browser preview) and `terminal_restart`.

---

## Milestone 5: Unify Broken Cross-Panel Loops (DX)

**Goal:** Eliminate every copy-paste dead end between Terminal, Diff, Tool Cards, PRs, Files, Browser, and Notes.

### 5.1 Terminal -> Chat & Terminal -> Files
- **Terminal -> Chat (`apps/web/src/features/terminal/TerminalDock.tsx`):**
  - Add *"Send selection to chat"* (in terminal context menu & toolbar when text is selected) and *"Send last failed command to chat"* (using OSC 133 last non-zero exit command output from `TerminalService`), formatting a clean fenced block into the active thread's `PromptBox`.
- **Terminal -> Files (`apps/web/src/features/terminal/TerminalView.tsx`):**
  - Register a custom xterm link provider matching relative/absolute `path:line` and `path:line:col` patterns (TypeScript, ESLint, Vitest, Rust/Go/Python tracebacks). Clicking opens the file at that exact line/column inside Humanity's `FilesPanel` (`requestOpenFile`).

### 5.2 Diff, Tool Cards & PR Comments -> Built-in Editor + Configurable External Editor
- Wire `requestOpenFile(path, line)` across all file-bearing surfaces:
  - `HunkView.tsx`, `DiffTab.tsx`, and `TurnChangesDialog.tsx` (clickable file header + gutter "Open in Files" action; also pass `onReference` and line commenting support into `TurnChangesDialog`).
  - Tool call `Path` labels in `apps/web/src/features/tools/renderers/common.tsx` (making Read/Edit/Write paths clickable like `RichLinks`).
  - Inline PR comment file paths (`comment.path:comment.line`) in `apps/web/src/features/session/panel/OverviewTab.tsx`.
- **Configurable External Editor (`apps/web/src/lib/editor.ts`, `Settings → Editor`):**
  - Replace hardcoded `vscode://file/...` with a user preference supporting presets (`VS Code`, `Cursor`, `Windsurf`, `Zed`, `JetBrains`, or custom URL/command template) plus an **"Open folder in file manager"** action for project/worktree folders.

### 5.3 Chat, Browser & Notes Loops
- **Chat Code Blocks -> Terminal (`apps/web/src/features/chat/Markdown.tsx`, `codePlugin.ts`):** Add a **"Run in terminal"** button alongside Copy on shell/bash/pwsh/sh fenced code blocks (opens/targets active terminal tab and sends the command, or pastes without pressing Enter if preferred).
- **Browser `ServerList` -> Terminal (`apps/web/src/features/browser/ServerList.tsx`):** Add a button on each server row to jump directly to its owning terminal (`showTerminal(server.terminalId)`).
- **Recording -> Chat (`apps/web/src/features/browser/BrowserView.tsx`):** Add **"Attach to message"** and **"Copy path"** actions next to `Reveal` in `RecordingNotice`.
- **Notes -> Chat (`apps/web/src/features/notes/NotesPanel.tsx`):** Add a **"Send to chat"** / **"Send selection to chat"** button and an optional Markdown checklist preview toggle.

### Required Mock-Data Screenshots (Milestone 5)
- `m5-terminal-to-chat-and-files.png`: `TerminalDock` showing mock `tsc`/Vitest error output with hovered clickable `path:line:col` link + context menu/toolbar showing *"Send selection to chat"* and *"Send last failed command to chat"*.
- `m5-diff-and-toolcard-file-links.png`: Workspace showing clickable file paths in a `ToolCallCard`, `TurnChangesDialog` (with inline commenting & Open-in-Files button), and `OverviewTab` PR comment links.
- `m5-codeblock-run-and-notes.png`: Assistant shell code block with **"Run in terminal"** button + `NotesPanel` with checklist preview and *"Send to chat"* button + `Settings → Editor` external editor picker.

---

## Milestone 6: Multi-Thread "Mission Control" & Unified Approval Inbox

**Goal:** Make supervising 4–10 concurrent autonomous threads effortless without clicking through threads one by one.

### 6.1 Unified Cross-Thread Approval Inbox
- Create `apps/web/src/features/review/ApprovalInbox.tsx` (accessible via a header/sidebar badge showing total waiting items across all threads, Command Palette, and a dedicated shortcut e.g. `Mod+Shift+A`):
  - Lists every pending `ChangeCard`, `ConfirmationCard`, and `QuestionPanel` across all threads, grouped by thread/project with worktree/branch context.
  - Supports inline diff preview, allow/deny with note, keyboard triage (`a`/`d`/`c`, `j`/`k` between items), **"Jump to thread"**, and **"Approve all pending in this thread"** (with explicit count confirmation and never auto-approving sensitive/protected paths in bulk without flagging them).

### 6.2 Richer Sidebar Telemetry & Bulk Thread Operations
- Enrich `apps/web/src/features/sidebar/ThreadLink.tsx` (respecting Default vs Minimal density):
  - Compact diff stat badge (`+120 -30`), PR/CI status dot (passing/failing/merged), pending-approval count pill, and subtle live activity line (e.g., `Editing SessionService.ts` / `Running checks`).
- Add **multi-select mode** in `apps/web/src/features/sidebar/AppSidebar.tsx` (`Shift+click` / checkbox toggle) with a bulk action bar: **Archive**, **Move to group**, **End threads**, and **Clean up worktrees**.

### 6.3 Cross-Thread File-Overlap Conflict Radar
- Generalize `sharedFiles()` from `apps/web/src/features/compare/CompareDialog.tsx` into a daemon/client selector over all active threads belonging to the same `projectId`.
- Surface a subtle **overlap warning badge** in `SessionHeader` and `DiffTab` (e.g., *"2 files also modified in thread 'Refactor auth'"*) with a popover listing the overlapping files and clickable links to the sibling thread(s).

### 6.4 Split Right Shelf & Panel Maximize
- Upgrade `apps/web/src/features/layout/WorkspaceFrame.tsx` and `SessionPanel.tsx`:
  - Allow pinning **two shelf tools side-by-side** (e.g., `Files` + `Browser` or `Changes` + `Browser`) with a resizable divider when viewport width permits.
  - Add a **Maximize / Restore shelf** toggle button so developers can temporarily expand diffs, editor, or browser beyond the default chat minimum width clamp.

### Required Mock-Data Screenshots (Milestone 6)
- `m6-approval-inbox-dark.png` and `m6-approval-inbox-light.png`: Unified Approval Inbox populated with 4–5 mock pending items across 3 threads (file diff, shell command, protected path edit, agent question) showing the *"Approve all in thread"* control.
- `m6-sidebar-telemetry-and-bulk.png`: Sidebar showing 6+ mock threads with diff stats (`+N -M`), CI status dots, pending-approval pills, live phase labels, and the multi-select bulk action bar active.
- `m6-file-overlap-radar.png`: Thread header and `DiffTab` displaying the Cross-Thread File-Overlap Radar warning popover listing conflicting files across two mock active threads.
- `m6-split-shelf-layout.png`: `1920x1080` workspace with Chat + **Split Right Shelf** (`Files` editor alongside `Browser` preview) and the Maximize button visible.

---

## Milestone 7: Composer, Diff Review, Source Control & Observability Power-User Workflows

**Goal:** Bring Humanity's daily authoring, code review, and inspection ergonomics to IDE-grade polish.

### 7.1 Composer Power Features
- **Inline `/` Slash-Command Autocomplete:** Extend `apps/web/src/features/chat/useFileMention.ts` and `MentionTextarea.tsx` so typing `/` opens a fuzzy autocomplete menu for all available skills (Humanity, repo, and cross-agent skills) with descriptions, source badges, and keyboard selection.
- **Up-Arrow Prompt History:** Pressing `ArrowUp` when the composer is empty cycles through prior user prompts sent in the current thread (and `ArrowDown` moves forward back to empty/draft).
- **Immediate Steer Keybinding:** Add `Alt+Enter` (configurable/documented in composer hint) when the agent is busy to steer immediately instead of queueing.

### 7.2 Diff Review & Source Control Upgrades
- **Split Diff, Word-Level Diff & Context Expansion (`apps/web/src/features/diff/HunkView.tsx`, `packages/diff/`):**
  - Add a **Unified / Side-by-Side Split** toggle persisted in UI preferences.
  - Add **intra-line word-level diff highlighting** (using `diffWordsWithSpace` / `diffChars` in `packages/diff`).
  - Add **"Ignore whitespace"** toggle and **"Expand context (+20 lines)"** controls between hunks.
- **Large-Diff Triage & Per-File / Per-Hunk Discard (`apps/web/src/features/session/panel/DiffTab.tsx`):**
  - Add **Expand All / Collapse All**, per-file **Viewed** checkboxes (with progress counter e.g. `3 / 8 viewed`), file jump list, and `j`/`k` hunk/file navigation.
  - Add **Discard file** and **Discard hunk** actions (with confirmation dialog and backend RPC in `GitHandlers.ts` / `GitService.ts` using safe `git checkout -- :(literal)<path>` / patch reverse-apply).
- **Interactive `CommitsTab` (`apps/web/src/features/session/panel/CommitsTab.tsx`):**
  - Clicking any commit row expands/opens its full file diff inside Humanity (via `GitService.diffRange` / `git show`), including unpushed local commits.
- **PR Review Actions & Conflict Helper:**
  - Add review verdict selector (`Comment`, `Approve`, `Request changes`) in `PullRequestFiles.tsx` and inline **Reply to comment thread** in `OverviewTab.tsx` (wired to GitHub/GitLab APIs in `PullRequestService.ts`). Auto-widen the panel when PR files are expanded.
  - When `SyncButton.tsx` reports rebase conflicts, render the conflicted file list and a one-click **"Ask agent to resolve conflicts"** button that pre-fills/sends a structured conflict-resolution prompt.

### 7.3 Transcript & Context Observability
- **In-Transcript Search & Outline (`apps/web/src/features/chat/MessageList.tsx`):** Add `Mod+F` (when focus is in chat) search bar with match count, `Enter`/`Shift+Enter` navigation, and quick filter pills (`All`, `User prompts`, `File edits`, `Errors`), plus a compact jump-to-turn outline popover.
- **Per-Turn Cost/Token Pill (`apps/web/src/features/chat/AgentTurn.tsx`):** Display subtle per-turn token count and estimated cost alongside elapsed time and tool count.
- **Always-Inspectable Context Meter (`apps/web/src/features/session/UsageMeters.tsx`):** Show a subtle compact context ring/bar at all utilization levels (changing color as it nears the limit) with hover breakdown and one-click **"Start a fresh session"** at any time — don't hide it until `<=30%` left.

### Required Mock-Data Screenshots (Milestone 7)
- `m7-composer-slash-menu.png`: `MentionTextarea` with `/` typed showing the inline Skills autocomplete popover (with skill descriptions and provider/source badges).
- `m7-split-diff-and-triage.png`: `1920x1080` `DiffTab` in **Side-by-Side Split Diff** mode with word-level intra-line highlights, *"Viewed"* checkboxes (`3/7 viewed`), Expand/Collapse All, and Discard file/hunk controls.
- `m7-commits-diff-and-pr-review.png`: `CommitsTab` with an expanded unpushed commit diff, plus `PullRequestFiles` showing the `Approve / Request changes / Comment` selector and an inline comment reply box.
- `m7-rebase-conflict-helper.png`: `SyncButton` conflict popover displaying mock conflicted files and the **"Ask agent to resolve conflicts"** button.
- `m7-transcript-search-and-meters.png`: Chat transcript with the in-transcript search bar + filter pills open, per-turn token/cost pill on `AgentTurn`, and the always-visible context usage meter at ~45% usage.

---

## Milestone 8: Built-in Editor Polish & Keyboard Shortcuts Cheatsheet

**Goal:** Make the built-in editor feel snappy from anywhere in the workspace and make every shortcut discoverable. *(Explicitly excludes CLI, deep links, and system tray.)*

### 8.1 Global Workspace File Shortcuts
- Promote `Mod+P` (QuickOpen) and `Mod+Shift+F` (Workspace Search) from `FilesPanel.tsx` to the workspace level (`Workspace.tsx`), automatically opening the Files shelf and focusing the modal/search input from Chat, Source Control, or Browser (still respecting `insideTerminal`).

### 8.2 Editor Power Features (`apps/web/src/features/files/`)
- **Workspace Find & Replace (`FileSearch.tsx` + `FilesService.ts`):** Add Replace input, preview matched files/counts, per-file or "Replace all" execution (with undo/dirty-buffer coordination and `humanEdits` notification to the agent).
- **Go-to-Line (`Ctrl+G`) & Go-to-Symbol (`Ctrl+Shift+O`):** Add lightweight command inputs in `EditorPane.tsx`; wire Go-to-Symbol to the existing `searchSymbolsAtom` backend.
- **Tab Management & Tree Actions:**
  - Add `Mod+W` close active tab, `Ctrl+Tab` MRU tab switcher, and tab context menu (`Close`, `Close Others`, `Close All`, `Close Saved`, `Copy Path`, `Copy Relative Path`).
  - Add missing `FileTree` RowMenu items: `New Folder`, `Copy Path`, `Copy Relative Path`, `Reference in Chat`, `Reveal in File Manager`, `Open in External Editor`.
- **Unified Markdown Preview (`FilePreview.tsx`):** Wire `shikiCodePlugin`, `lazyMermaidPlugin`, and `RichLinks` into `FilePreview.tsx` (matching `chat/Markdown.tsx`), plus a split Edit + Preview toggle.

### 8.3 Central Keyboard Shortcuts Registry & Cheatsheet (`?`)
- Consolidate all workspace shortcuts into a typed registry (`apps/web/src/lib/shortcuts.ts`) grouped by category (`Navigation`, `Chat & Composer`, `Review & Approvals`, `Files & Editor`, `Terminal`, `Browser`).
- Add a searchable **Keyboard Shortcuts Cheatsheet** dialog opened via `?` (when not typing in an input/editor/terminal) or Command Palette (`Keyboard shortcuts`).

### Required Mock-Data Screenshots (Milestone 8)
- `m8-workspace-find-replace.png`: `FilesPanel` showing `FileSearch` in **Find & Replace** mode with mock matches across multiple files and replace preview.
- `m8-editor-symbol-and-markdown.png`: `EditorPane` showing Go-to-Symbol (`Ctrl+Shift+O`) overlay AND split Markdown Edit + Preview rendering Shiki syntax highlighting and a Mermaid diagram.
- `m8-shortcuts-cheatsheet.png`: Keyboard Shortcuts Cheatsheet dialog (`?`) displaying all categorized shortcuts cleanly in dark and light mode.

---

## Milestone 9: Project-as-Code (`.humanity.json`), Worktree Lifecycle & Granular Guardrails

**Goal:** Enable teams to share canonical project setup/checks/guardrails in Git and give power users fine-grained control over autonomous command/MCP permissions and spend limits.

### 9.1 Trust-Gated Repo Config (`.humanity.json`) & Worktree Lifecycle Hooks
- **Schema (`packages/contracts/src/domain/Project.ts`):**
  - Define `.humanity.json` schema supporting: `setupScript`, `teardownScript`, `copyIgnoredFiles` (glob/path list copied from main checkout into new worktrees, e.g., `[".env.local", ".env.development"]`), named `checks`, `branchPrefix`, `sensitivePaths` (additive only — repo config can never remove Humanity's default sensitive patterns), `defaultModel`, `mergeMethod`, `draftPullRequests`.
  - **Trust gate:** Reuse/extend `trustRepositorySettings` (default `false`). Never execute repo-defined `setupScript`, `teardownScript`, or `checks` until the human explicitly reviews and trusts the repo's `.humanity.json` (and re-prompt if script contents hash changes!). Local SQLite `ProjectSettings` cleanly override repo defaults.
- **Worktree Lifecycle (`apps/server/src/services/SessionService.ts`, `GitService.ts`):**
  - On `worktreeAdd`: copy matching `copyIgnoredFiles` from main checkout (symlink-safe, strictly inside repo root -> worktree), inject structured lifecycle env vars (`HUMANITY_WORKTREE_PATH`, `HUMANITY_ROOT_PATH`, `HUMANITY_BRANCH`, `HUMANITY_SESSION_ID`, `HUMANITY_PORT_OFFSET`), and run `setupScript`.
  - On `worktreeRemove` / thread end with worktree cleanup: run optional `teardownScript` before deleting the worktree.

### 9.2 Granular Permission Rules & Spend Guardrails
*(Note: This intentionally extends the "Autonomy first" amendment with opt-in project-level pattern rules while preserving the invariant that every non-read call still passes through Humanity's own check.)*
- **Pattern Rules (`packages/contracts/src/domain/Policy.ts`, `Project.ts`):**
  - Allow per-project ordered rules (`allow` | `ask` | `deny`) matching:
    - Shell command prefixes/globs (e.g., `allow: ["npm test*", "npm run lint"]`, `ask: ["git push*"]`, `deny: ["rm -rf /*"]`).
    - Specific MCP server/tool patterns (e.g., `allow: ["mcp__github__get_*"]`, `ask: ["mcp__postgres__*"]`).
  - Upgrade `DecisionActions.tsx` on `ConfirmationCard`: alongside *"Allow"* and *"Always allow in this thread"*, offer **"Allow matching `<command prefix>` in this project"** (saving a scoped pattern rule instead of blanket-allowing all `Bash`).
- **Token / Cost Guardrails (`packages/contracts/src/domain/Project.ts`, `Session.ts`, `SessionService.ts`):**
  - Optional soft/hard per-thread or daily project USD/token budget cap. When reached, pause before the next turn (or prompt the human to continue with a clear budget-reached banner) so runaway autonomous loops can't burn quota silently.

### 9.3 Web UI Updates
- Add a **Repository Config (`.humanity.json`)** status & trust review card in `ProjectOptions.tsx` showing detected file, diff/preview of scripts to trust, and merged effective settings.
- Add a **Permission Rules & Budgets** section in `ProjectPermissions.tsx` / `ProjectOptions.tsx` to add/reorder/delete command & MCP rules and configure spend caps.

### Required Mock-Data Screenshots (Milestone 9)
- `m9-repo-config-trust-panel.png`: `Settings → Projects` displaying a detected `.humanity.json` with a trust review banner listing `setupScript`, `teardownScript`, `copyIgnoredFiles`, and named `checks`.
- `m9-permission-rules-and-budgets.png`: Project permissions editor populated with mock `allow` / `ask` / `deny` command & MCP pattern rules plus a configured thread/project spend cap, alongside a `ConfirmationCard` showing the *"Allow matching `npm test*` in this project"* action.
- `m9-budget-guardrail-banner.png`: Thread view showing the budget-limit pause banner with current spend vs cap and *"Raise cap & continue"* button.

---

## Summary Checklist for the Implementing Agent

Before reporting any milestone complete:
1. Run `npm run lint`, `npm run typecheck`, and `npm run test` — all must pass with zero errors.
2. Verify all Humanity hard rules (`npm` only, pinned Effect versions, arg-array `git`, no `bypassPermissions`/`never`, disk confinement, no secrets in DB, `ToolsPreferences` toggles + token estimates for new MCP tools).
3. Capture **every required mock-data screenshot** listed in the milestone under `docs/screenshots/ade-roadmap/`, verify each image visually, and present the Visual Verification Table to the human for review.
