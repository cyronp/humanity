import type { Scenario } from "../fixtures.ts"
import { m1DraftPersistence, m1ProtectedPath, m1TerminalPermission } from "./m1.ts"
import { m2BrowserErrorsDrawer, m2PreviewToolCards, m2SettingsToolsPreview } from "./m2.ts"
import { m3AgentSecretGate, m3ChecksBarAndTurn, m3ProjectChecksSettings } from "./m3.ts"
import { m4MultiThreadTools, m4TerminalListUrls } from "./m4.ts"
import {
  m5CodeblockRunAndNotes,
  m5DiffAndToolcardFileLinks,
  m5SettingsExternalEditor,
  m5TerminalToChatAndFiles,
} from "./m5.ts"
import {
  m6ApprovalInbox,
  m6FileOverlapRadar,
  m6SidebarTelemetryAndBulk,
  m6SplitShelfLayout,
} from "./m6.ts"
import {
  m7CommitsDiffAndPrReview,
  m7ComposerSlashMenu,
  m7PrReviewVerdict,
  m7RebaseConflictHelper,
  m7SplitDiffAndTriage,
  m7TranscriptSearchAndMeters,
} from "./m7.ts"
import { m8EditorSymbolAndMarkdown, m8ShortcutsCheatsheet, m8WorkspaceFindReplace } from "./m8.ts"
import {
  m9AllowMatchingRule,
  m9BudgetGuardrailBanner,
  m9PermissionRulesAndBudgets,
  m9RepoConfigTrustPanel,
} from "./m9.ts"

export const scenarios: Readonly<Record<string, Scenario>> = {
  "m1-protected-path": m1ProtectedPath,
  "m1-terminal-permission": m1TerminalPermission,
  "m1-draft-persistence": m1DraftPersistence,
  "m2-browser-errors-drawer": m2BrowserErrorsDrawer,
  "m2-preview-tool-cards": m2PreviewToolCards,
  "m2-settings-tools-preview": m2SettingsToolsPreview,
  "m3-project-checks-settings": m3ProjectChecksSettings,
  "m3-checks-bar-and-turn": m3ChecksBarAndTurn,
  "m3-agent-secret-gate": m3AgentSecretGate,
  "m4-multi-thread-tools": m4MultiThreadTools,
  "m4-terminal-list-urls": m4TerminalListUrls,
  "m5-terminal-to-chat-and-files": m5TerminalToChatAndFiles,
  "m5-diff-and-toolcard-file-links": m5DiffAndToolcardFileLinks,
  "m5-codeblock-run-and-notes": m5CodeblockRunAndNotes,
  "m5-settings-external-editor": m5SettingsExternalEditor,
  "m6-approval-inbox": m6ApprovalInbox,
  "m6-sidebar-telemetry-and-bulk": m6SidebarTelemetryAndBulk,
  "m6-file-overlap-radar": m6FileOverlapRadar,
  "m6-split-shelf-layout": m6SplitShelfLayout,
  "m7-composer-slash-menu": m7ComposerSlashMenu,
  "m7-split-diff-and-triage": m7SplitDiffAndTriage,
  "m7-commits-diff-and-pr-review": m7CommitsDiffAndPrReview,
  "m7-pr-review-verdict": m7PrReviewVerdict,
  "m7-rebase-conflict-helper": m7RebaseConflictHelper,
  "m7-transcript-search-and-meters": m7TranscriptSearchAndMeters,
  "m8-workspace-find-replace": m8WorkspaceFindReplace,
  "m8-editor-symbol-and-markdown": m8EditorSymbolAndMarkdown,
  "m8-shortcuts-cheatsheet": m8ShortcutsCheatsheet,
  "m9-repo-config-trust-panel": m9RepoConfigTrustPanel,
  "m9-permission-rules-and-budgets": m9PermissionRulesAndBudgets,
  "m9-allow-matching-rule": m9AllowMatchingRule,
  "m9-budget-guardrail-banner": m9BudgetGuardrailBanner,
}
