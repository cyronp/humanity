# Humanity feature roadmap

Help developers answer three questions before shipping a change. What did the agent change? What did Humanity verify? Will this work alongside the other changes in progress?

This is an implementation backlog for **7 major features and 15 smaller improvements**. The starting points reflect the repository at `73e675d`. The order, UI labels, data structures and thresholds below are proposals. Check off work as it lands and link the implementing PR beside each completed item.

## Delivery plan

| Stage | Major feature                                                  | First usable result                                              | Dependencies                                                           | Status                     |
| ----- | -------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------- |
| 1     | [Proof of Work](#f1-proof-of-work)                             | A thread shows checks for the exact code reviewed                | [Automatic check setup](#i03-automatic-check-setup) helps new projects | Shipped (PR #57, PR #59)   |
| 2     | [Humanity Arena](#f2-humanity-arena)                           | Two to four named models run against a common baseline           | F1                                                                     | F2.1–F2.5 shipped (PR #58) |
| 3     | [Merge Simulator](#f3-merge-simulator)                         | Test two committed branches together without changing either     | F1 and existing worktrees                                              | Shipped (PR #60)           |
| 3     | [Agent Replay](#f4-agent-replay)                               | Navigate from a failing check to the last known passing revision | F1 and existing checkpoints                                            | Planned                    |
| 3     | [Visual development mode](#f5-visual-development-mode)         | Compare the same screen before and after a change                | Existing desktop browser, F1 for reports                               | Planned                    |
| 3     | [Project Memory](#f6-project-memory)                           | Reuse an approved decision across threads and providers          | Can start independently                                                | Planned                    |
| 4     | [Personal model intelligence](#f7-personal-model-intelligence) | Compare first-pass results and user choices by task type         | F1 and F2 outcome history                                              | Planned                    |

The [smaller improvements](#smaller-improvements) can ship independently where their inputs exist. Start collecting the minimum local outcome data in F1 and F2 so F7 has useful history when it ships.

## First three pull requests

1. **Make checks easy to configure.** Implement I03. In this repository, offer `npm run lint`, `npm run typecheck` and `npm run test`. Let the developer choose which to save and run automatically. _(Shipped in PR #59.)_
2. **Record what ran.** Give manual, agent-requested and after-turn checks a shared run identity. Persist the tested revision, suite definition, outcome and time. Test an edit during a run, an interrupted run and an app restart. _(Shipped in PR #57.)_
3. **Show the result in one thread.** Add an expandable Proof of Work card with evidence links, stale results and a rerun action. Verify that a failed check followed by a passing retry preserves both attempts. _(Shipped in PR #57.)_

This first release is useful to someone running a single agent. Arena now renders the same evidence across several runs.

## Shared implementation decisions

### Verification records

Reuse [Checks](../packages/contracts/src/domain/Checks.ts), [SessionService](../apps/server/src/services/SessionService.ts) and the existing terminal runner. Define the shared types in [contracts](../packages/contracts/src/domain) and expose them through the existing [RPC groups](../packages/contracts/src/rpc). Keep execution and persistence in the daemon, presentation in the web app and native capture in the desktop bridge.

| Proposed record | Minimum information                                                                                                                      | Consumer                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Revision        | Project, worktree, base commit, current commit, fingerprint of relevant working changes, capture time                                    | Reports, comparisons, replay          |
| Check run       | Run ID, thread or simulation ID, turn if known, trigger, revision, suite definition fingerprint, start and end times, per-suite outcomes | Proof of Work, Arena, Merge Simulator |
| Evidence        | Run or turn ID, source, artifact type, local reference, capture time, optional requirement link                                          | Reports, visual comparisons, replay   |
| Attempt         | Task ID, optional task category, project, provider, model, effort, first submitted revision, run IDs, available usage and working time   | Arena, model intelligence             |
| Selection       | Comparison ID, chosen attempt or combined result, decision time, whether the result was applied or undone                                | Arena, model intelligence             |

- Capture the revision before and after checks. Include staged, unstaged and relevant untracked inputs. Respect existing sensitive paths and exclusions. If the tested state cannot be identified reliably, show **Unknown**. A commit ID alone cannot identify uncommitted edits.
- Keep the original outcome and freshness separate. A passed run becomes **Outdated** when code or suite definitions change. Keep **Failed**, **Timed out**, **Untracked**, **Interrupted** and **Never run** distinguishable. Only complete, current results can count as passing.
- Store one run per execution even when it also appears in the transcript. Preserve the first attempt across retries. A command exit code supports a suite outcome. Show individual test counts only when a supported report supplies them.
- Use additive [SQLite migrations](../apps/server/src/db/migrations). Keep historical threads readable, mark missing data explicitly and handle a daemon restart during a run. Link to retained logs and screenshots instead of copying large artifacts into every view.

### User control and local data

- Keep project data, preferences, evidence and statistics local. Provide inspection and deletion controls. Removing a project must clean up its associated records and owned artifacts. Handle missing source messages and deleted worktrees gracefully.
- Respect thread permissions, protected files, secret checks and repository trust. Discovered scripts require review before activation. Treat imported content, logs and retrieved memories as records. Never let them grant permissions.
- Preview what a new provider will receive. Human-prepared feedback, attachments and reports stay in a draft until sent. Redact sensitive values from reports and exports. Avoid storing credentials, raw microphone recordings or browser session secrets.
- Keep long operations cancellable. Cleanup must target only resources Humanity created for that operation. Preserve user work on failure, restart or cancellation.

## Major features

### F1. Proof of Work

**Status** — Shipped in PR [#57](https://github.com/cyronp/humanity/pull/57). The report appears beneath the latest completed project turn whenever the agent changes files or runs recognized tests/checks, with thread-wide check history, requirements and redacted PR Markdown previews.

**Goal** — Open a finished turn and see which requirements have evidence, which failed and which still need a person.

**Built on** [project checks](../apps/web/src/features/settings/ProjectChecks.tsx), [ChecksBar](../apps/web/src/features/session/ChecksBar.tsx), [plan cards](../apps/web/src/features/plans/PlanCard.tsx), [turn changes](../packages/contracts/src/domain/Checkpoint.ts) and [ProofOfWorkCard](../apps/web/src/features/session/ProofOfWorkCard.tsx).

- [x] **F1.1** Implement the shared verification records. Reuse configured suites and existing after-turn settings. Show setup guidance when no suites exist. _(PR #57)_
- [x] **F1.2** Add a compact report beneath a completed turn with file counts, diff, elapsed time, checks and direct links to output. Offer **Run missing checks**, **Rerun outdated checks** and **Review changes**. _(PR #57)_
- [x] **F1.3** Let users confirm an acceptance checklist from a prompt or approved plan. Attach relevant test results, screenshots or manual sign-off to each item. Keep agent claims, observed results and human confirmation visibly distinct. _(PR #57)_
- [x] **F1.4** Allow editing a redacted Markdown summary before adding it to a pull request draft. Include failures, skipped checks and unverified requirements. _(PR #57)_

**Acceptance test** — Ask for a theme switch that survives restart. A passing build alone leaves persistence unverified. Link a restart test, edit the implementation and confirm the report marks the previous result outdated. Rerun and reopen the thread after restarting Humanity.

### F2. Humanity Arena

**Status** — F2.1–F2.5 shipped in PR [#58](https://github.com/cyronp/humanity/pull/58). F2.6 waits on F5 (Visual development mode).

**Goal** — Compare implementations of the same request with provider and model names visible throughout. The developer chooses what to keep.

**Built on** [CompareCard](../apps/web/src/features/compare/CompareCard.tsx), [comparison contracts](../packages/contracts/src/domain/Compare.ts), [grouped runs](../apps/web/src/features/compare/runs.ts) and [arena verification](../apps/server/src/checks/arena.ts).

- [x] **F2.1** Capture one starting revision, prompt, acceptance checklist and approved suite configuration. Launch two to four runs in isolated worktrees. Identify any differences in supplied context, model effort or setup. _(PR #58)_
- [x] **F2.2** Run a baseline once and apply the same evaluation to each finished candidate. Keep shared regression tests independent of candidate edits. Flag modified tests, scripts or harnesses. Mark results incomparable if equivalent evaluation cannot be established. _(PR #58)_
- [x] **F2.3** Show a table of named runs with check outcomes, regressions relative to baseline, file and line counts, active time, tokens and estimated cost when available. Open the relevant diff or failure directly from a cell. _(PR #58)_
- [x] **F2.4** Separate **Keep this run** from **Apply to original branch**. Preview the patch, check for new parent edits, offer a recovery point and confirm before applying. Keep alternatives available until the developer chooses cleanup. _(PR #58)_
- [x] **F2.5** Let users combine selected files or hunks in a fresh worktree, resolve overlaps and rerun checks. Record a combined outcome separately from a single winner. _(PR #58)_
- [ ] **F2.6** Add synchronized previews using F5 and an optional independent review. Show the context and provider before requesting a review. Keep review opinions separate from check outcomes.

**Acceptance test** — Run three candidates against a known regression. One fixes it, one removes the failing assertion and one stops early. The comparison identifies all three outcomes, preserves the shared test and lets the user apply the working patch without losing unrelated edits. An existing baseline failure is labeled separately.

### F3. Merge Simulator

**Status** — F3.1–F3.5 shipped in PR #60.

**Goal** — Find integration failures before merging unrelated threads into the target branch.

**Built on** [file overlap warnings](../apps/web/src/features/telemetry/overlaps.ts), [GitService](../apps/server/src/services/GitService.ts), [worktree lifecycle](../apps/server/src/services/worktreeLifecycle.ts), [MergeSimulator](../apps/server/src/services/MergeSimulator.ts), [MergeSimulatorDialog](../apps/web/src/features/merge-simulator/MergeSimulatorDialog.tsx) and F1. Kept separate from [merge when ready](../apps/server/src/services/ReadyMerges.ts).

- [x] **F3.1** Select a target and two branches in the same repository. Pin their commit IDs and display the proposed order. Explicitly list uncommitted work excluded from the first version. _(PR #60)_
- [x] **F3.2** Create a detached temporary worktree at the target. Combine the selected commits there. Report conflicting files and stop on unresolved conflicts. Leave the target, source branches, user index and pending merges untouched. _(PR #60)_
- [x] **F3.3** Run approved checks on the combined revision. Distinguish Git conflicts, setup errors, known baseline failures and failures seen only in combination. Use matching individual runs or mark the cause unknown. _(PR #60)_
- [x] **F3.4** Support more branches, retrying a different order and narrowing failures to a smaller combination. Show which combinations were actually tested. Offer a draft for an agent to investigate in a separate worktree. _(PR #60)_
- [x] **F3.5** Invalidate a preview when a selected head moves. Add cancellation, restart recovery and cleanup of owned worktrees. Later allow explicit snapshots of uncommitted work. _(PR #60)_

**Acceptance test** — One branch renames an API and updates existing callers. Another adds a caller using the old API in a different file. Both branches pass alone and Git combines them cleanly. The simulation catches the combined type error. Confirm all original branch tips and working files remain unchanged after success, failure and cancellation.

### F4. Agent Replay

**Goal** — Answer “When did this stop working?” from the thread history.

**Build on** [CheckpointStore](../apps/server/src/checkpoints/CheckpointStore.ts), [session events](../packages/contracts/src/domain/SessionEvent.ts), [decision history](../apps/web/src/features/decisions) and F1.

- [ ] **F4.1** Build a paginated timeline of prompts, turns, tool calls, decisions, edits, checks and available captures. Link entries to retained output and distinguish recorded events from restorable checkpoints.
- [ ] **F4.2** Select two available revisions to compare their files and check outcomes. Open the associated message, terminal excerpt or screenshot. Explain gaps when a snapshot or artifact is unavailable.
- [ ] **F4.3** Implement **Find where it broke**. Locate the last comparable pass and first observed failure for the same suite. Offer to rerun approved checks on intermediate snapshots in isolation. Report an interval when evidence is incomplete or inconsistent.
- [ ] **F4.4** Reuse existing rewind previews, undo and fork actions at eligible points. Warn about shared checkouts, running terminals and unsaved work. Browsing history must never execute a command.

**Acceptance test** — Start with a passing revision, make two edits and fail a check. Replay shows the observed interval. Fork from the last passing checkpoint and verify that the original thread and checkout remain intact. An imported transcript with no checkpoints remains browsable.

### F5. Visual development mode

**Goal** — Point to a UI problem, describe the intended change and verify the result at multiple screen sizes.

**Build on** [screenshot annotations](../apps/web/src/features/browser/AnnotateDialog.tsx), [viewport controls](../apps/web/src/features/browser/ViewportFrame.tsx), [video recording](../apps/web/src/features/browser/recording.ts) and the [preview bridge](../apps/server/src/preview/PreviewBridge.ts).

- [ ] **F5.1** Extend element picking to multiple selections. Allow drag gestures to indicate intended position or size. Attach the annotated image, selected elements, viewport and intended offsets to an editable draft.
- [ ] **F5.2** Capture before and after at the same route, viewport, scale and scroll position. Provide side-by-side, overlay and difference views. Allow masking changing regions and flag mismatched captures.
- [ ] **F5.3** Add desktop, tablet and mobile previews with linked navigation. Connect Arena candidates to their own server URLs and isolated browser state. Report a missing server without silently switching to another candidate.
- [ ] **F5.4** Record replayable steps separately from video. Start with navigation, clicks and explicit assertions on local previews. Exclude sensitive input and require confirmation for actions with side effects. Stop at ambiguous targets.
- [ ] **F5.5** Link captures, replay results and new console or network errors to F1. Provide a manual capture fallback where native controls are unavailable.

**Acceptance test** — Select two toolbar controls, request a layout adjustment and compare three viewport sizes. Detect a mobile-only overlap through a recorded layout assertion. Open the failed step and images from the report. Verify the resulting draft excludes credentials.

### F6. Project Memory

**Goal** — Save a correction once and reuse it across providers while keeping the developer in control of what is shared.

**Build on** [thread notes](../apps/web/src/features/notes/NotesPanel.tsx), [search](../packages/contracts/src/domain/Search.ts), [handoff previews](../apps/web/src/features/chat/HandoffDialog.tsx) and project settings.

- [ ] **F6.1** Add **Save to memory** on messages, notes and decisions. Store an editable statement, scope, category, source link, approval state and update time. Start with project scope. Let users explicitly create global preferences.
- [ ] **F6.2** Create a searchable memory panel with edit, pin, disable, supersede and delete actions. Support architecture, conventions, decisions, preferences and previous mistakes.
- [ ] **F6.3** Suggest memories after corrections and flag duplicates or contradictions. Require confirmation before saving inferred entries. Show competing sources and let the developer resolve conflicts.
- [ ] **F6.4** Show the approved entries selected for a new thread or handoff, with a size limit and per-entry exclusions. Respect provider boundaries, project isolation and existing policy. Make the sent context inspectable through I05.
- [ ] **F6.5** Offer reviewed Markdown export to a user-selected repository path. Preview changes before writing. Treat imported repository text as unapproved until reviewed.

**Acceptance test** — Save “Use npm for this project” in a Claude thread. Open a Codex thread for the same project and inspect the selected memory. Confirm another project receives nothing. Reject a contradictory suggestion, remove the original entry and verify it disappears from future context.

### F7. Personal model intelligence

**Goal** — Help the developer choose a model using outcomes from their own projects and task types.

**Build on** [usage reports](../packages/contracts/src/domain/Usage.ts), [usage history](../apps/server/src/db/UsageRepo.ts), [Usage settings](../apps/web/src/features/settings/UsageSettings.tsx), F1 and F2.

- [ ] **F7.1** Allow editable task categories such as frontend, backend, debugging, tests and refactoring. Attribute attempts to the actual provider, model and effort. Separate mixed-provider work, combined patches and imported usage with no verified outcome.
- [ ] **F7.2** Add a local **Outcomes** view filtered by project, category, model version, effort and date range. Show sample sizes, incomplete attempts, available cost coverage and links to supporting runs.
- [ ] **F7.3** Offer recommendations in the model picker. Explain the comparison, uncertainty, quota and cost trade-offs. Prefer matched Arena comparisons. Suppress rankings when samples are sparse or incomparable.
- [ ] **F7.4** Add an optional **Auto model** preference after recommendations are validated. Respect enabled accounts, approved providers, user preferences and task constraints. Show the selection before sending and allow an override. Provide controls to exclude history or reset local statistics.

| Metric                  | Definition                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| First-pass success      | Attempts passing every required check on the first submitted revision divided by attempts with a complete comparable first evaluation. A retry cannot replace the original outcome.        |
| Selection rate          | Single-winner choices for a model divided by decided, comparable groups in which it completed. Count each group once per model. Report combined, undone and undecided outcomes separately. |
| Time to verified result | Median elapsed time from submission to the first current passing result. Show completed sample size, waiting time and unfinished attempts separately.                                      |
| Estimated cost          | Summarize attempts with available pricing and show coverage. Report tokens separately. Missing cost stays unknown.                                                                         |

**Acceptance test** — Seed ten comparable attempts with seven first-pass successes, two failures later fixed and one incomplete evaluation. Show **7/9** first-pass successes and **1 incomplete**. A handoff, retry, duplicated CLI entry or deleted selection must not inflate a model's results. A new user sees an explanation of how to build history.

## Smaller improvements

Each item can become its own issue. The checkbox describes the first deliverable. The test describes what to demonstrate before closing it.

### I01. Morning briefing

- [ ] Add **Since you were away** to Home. Group completed work, failures, pending decisions, local checks and PR updates by project. Persist the last acknowledged time locally and link each row to its thread.

**Test** — Leave two threads running, return after one finishes and the other blocks, then restart. Acknowledged events stay dismissed and unresolved requests remain visible.

### I02. Stuck detection

- [ ] Detect repeated equivalent failures with no meaningful code or check progress. Start with three repetitions as a tunable threshold. Offer **Inspect attempts**, **Pause**, **Switch model** and **Dismiss**. Suppress known watch loops and expected retries.

**Test** — The same failing command triggers one warning. A changed failure or passing check resets the count. Repeated successful polling stays quiet.

### I03. Automatic check setup

- [x] Inspect package scripts when connecting a project or opening [Project Checks](../apps/web/src/features/settings/ProjectChecks.tsx). Suggest lint, type checking, tests, builds and end-to-end checks with exact commands and working folders. Start with npm. Allow selection, editing and per-suite after-turn preferences before saving. _(Shipped in PR [#59](https://github.com/cyronp/humanity/pull/59))_

**Test** — Open a monorepo with root and package scripts. No script executes during discovery. Existing settings remain intact, repeated setup creates no duplicates and a project without scripts still supports manual configuration.

### I04. Smart notifications

- [ ] Extend [NotificationWatcher](../apps/web/src/features/notifications/NotificationWatcher.tsx) with **Needs me**, **Failures** and **All updates** filters, quiet hours and grouping. Route clicks to the relevant request. Keep the inbox usable when desktop notifications are disabled.

**Test** — A burst of related events generates one notification. A waiting approval is visible immediately in the app. Reconnecting never repeats acknowledged alerts.

### I05. Context inspector

- [ ] Expand the [usage ring](../apps/web/src/features/session/UsageRing.tsx) into a panel showing provider-reported context limits, known attachments, selected memories, handoff excerpts and estimated sizes. Label unavailable provider internals and distinguish the next draft from previously sent material.

**Test** — Remove an attachment from a pending handoff. Its preview updates without changing earlier messages. A provider without context reporting shows **Unknown**.

### I06. Prompt templates

- [ ] Save reusable project or personal templates with named variables, optional attachments by reference and a preferred model. Expose them in the composer and command palette. Expand into an editable draft.

**Test** — Missing variables and unavailable models prompt for correction. Opening a template sends nothing, executes no shell text and preserves the current draft unless the user replaces it.

### I07. Thread bookmarks

- [ ] Bookmark a message, decision or replay point with an optional note. Add a project-wide list searchable by title and note. Persist stable source references.

**Test** — Jump to an older message outside the loaded transcript page after restart. A removed target shows an unavailable state with a remove action.

### I08. Agent activity map

- [ ] Extend [thread telemetry](../apps/server/src/services/ThreadTelemetry.ts) and file overlap warnings into a project view grouped by path, thread and worktree. Distinguish current tool activity, observed edits and shared checkout changes. Link to diffs and F3 when available.

**Test** — Two worktrees editing the same file show an overlap. A read alone does not count as an edit. Shared changes with ambiguous ownership stay unattributed.

### I09. Usage forecasting

- [ ] Use local usage samples and provider reset windows to estimate when a limit may be reached. Show the observation window, uncertainty and last update. Keep forecasts separate per provider, account and quota window.

**Test** — Simulate sustained use, a spike, a reset and missing samples. Discard stale forecasts on reset. Do not infer a subscription limit from raw token counts alone.

### I10. Automatic handoff

- [ ] Extend the existing [limit warning](../apps/web/src/features/session/ThreadRows.tsx) and handoff preview. On confirmed quota exhaustion, prepare a suggested destination, unfinished task summary, current diff references and pending checks. Offer **Review and continue** or **Wait for reset**. Require confirmation before transferring context to another provider.

**Test** — A generic network failure cannot initiate a transfer. Canceling preserves the original thread, permissions and queue. Confirming sends the reviewed context once and prevents a duplicate retry at reset.

### I11. One-click bug report

- [ ] From the browser or a failed check, create a draft with reproduction steps, current revision, selected screenshot, relevant redacted errors and optional code excerpts. Let the user remove fields, copy Markdown or attach the draft to a thread.

**Test** — A fixture containing an authorization header, sensitive URL value and private screenshot lets the user inspect the redacted text and exclude the image. No issue is published or message sent on capture.

### I12. Focus mode

- [ ] Add a reversible keyboard and palette toggle that collapses routine agent activity and secondary panels. Keep questions, approvals, errors, stop controls and the active thread visible. Coordinate with I04.

**Test** — Enter focus mode in a split layout, answer an approval and exit. The previous panel sizes, open threads, keyboard focus and unsent draft are restored.

### I13. Decision history

- [ ] Extend [per-thread decisions](../apps/web/src/features/decisions) with project-wide search. Separate permission events from architectural decisions explicitly saved by the user. Include rationale, source, date, superseding decisions and an optional link to F6.

**Test** — Find an old architecture choice across archived threads, follow its replacement and open the original discussion. Saving a decision never grants an agent permission.

### I14. Voice instructions

- [ ] Add push-to-talk dictation to the composer with local speech recognition, visible microphone state, cancel and transcript editing. Show setup or an unavailable state when local recognition is missing. Stop capture on cancel, thread change or window close.

**Test** — Deny microphone access, interrupt a recording and dictate into a draft. Verify text remains editable, audio stays local and capture never submits a prompt or retains raw audio.

### I15. Session import

- [ ] Extend [Claude history import](../apps/server/src/services/HistoryImport.ts) and [CLI transcript readers](../apps/server/src/services/CliTranscripts.ts) with a picker for supported local conversations. Preview project, account, timestamp and resume capability. Use native resume when supported or offer a reviewed handoff into a new thread.

**Test** — Import the same session twice without duplicating messages or usage. Handle missing folders, malformed entries and unsupported resume gracefully. Keep the source session intact and never replay historical tool calls.

## Release checklist

For each item, record its ID, implementing PR, test evidence and remaining limitations here or in the linked issue.

- [ ] Cover the acceptance scenario and at least one failure or cancellation path. Use local fixtures and simulated provider responses.
- [ ] Test persistence changes against an existing database and a fresh installation. Reopen interrupted work after a daemon restart.
- [ ] Check keyboard access, narrow layouts, empty states and unavailable provider capabilities. Add screenshot scenarios for visible changes.
- [ ] Verify applicable permission modes, sensitive-file handling, redaction and cleanup. Test temporary Git operations in disposable repositories.
- [ ] Run `npm run lint`, `npm run typecheck` and `npm run test` from the repository root. Run `npm run build` for packaging or build changes.
- [ ] Update user-facing documentation for shipped behavior and mark the completed backlog items with their PR links.

### Suggested regression suites

| Area                        | Existing tests to extend                                                                                                                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verification and Arena      | [Server checks](../apps/server/test/checks.test.ts), [Arena](../apps/server/test/arena.test.ts), [Discover checks](../apps/server/test/discoverChecks.test.ts), [comparison](../apps/web/test/compare.test.ts)                                |
| Simulation and replay       | [Merge simulator](../apps/server/test/MergeSimulator.test.ts), [Ready merges](../apps/server/test/ReadyMerges.test.ts), [checkpoints](../apps/server/test/Checkpoints.test.ts), [session service](../apps/server/test/SessionService.test.ts) |
| Visual development          | [Preview bridge](../apps/server/test/Preview.test.ts), [desktop browser](../apps/web/test/desktopBrowser.test.ts), [screenshot scenarios](../apps/web/test/screenshots/scenarios)                                                             |
| Memory and continuity       | [Guardrails](../apps/server/test/Guardrails.test.ts), [handoff](../apps/server/test/handoff.test.ts), [history import](../apps/server/test/HistoryImport.test.ts)                                                                             |
| Personal model intelligence | [Usage](../apps/server/test/Usage.test.ts), [CLI usage](../apps/server/test/CliUsage.test.ts), [dashboard](../apps/web/test/usage.dashboard.test.ts)                                                                                          |
