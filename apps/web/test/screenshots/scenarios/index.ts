import {
  twoThreads,
  twoThreadsAsking,
  twoThreadsBeside,
  twoThreadsBesideTools,
  twoThreadsQuestion,
  twoThreadsTerminal,
} from "./beside.ts"
import { activity, activityRefused } from "./activity.ts"
import {
  threadActions,
  threadActionsWorking,
  threadActionsNoCheckpoint,
  threadActionsManyFiles,
  threadActionsRefused,
} from "./threadActions.ts"
import { compareRuns, compareRunsKept, compareRunsLong, compareRunsWorking } from "./compare.ts"
import type { Scenario } from "../fixtures.ts"
import { draftPersistence, protectedPath, terminalPermission } from "./approvalsAndDrafts.ts"
import {
  agentImageLinks,
  agentImages,
  browserErrorsDrawer,
  previewToolCards,
  settingsToolsPreview,
} from "./preview.ts"
import { agentSecretGate, checksBarAndTurn, projectChecksSettings } from "./checksAndSecrets.ts"
import { multiThreadTools, terminalListUrls } from "./multiAgent.ts"
import {
  codeblockRunAndNotes,
  diffAndToolcardFileLinks,
  settingsExternalEditor,
  terminalToChatAndFiles,
} from "./crossPanel.ts"
import {
  approvalInbox,
  fileOverlapRadar,
  sidebarTelemetryAndBulk,
  splitShelfLayout,
} from "./missionControl.ts"
import {
  commitsDiffAndPrReview,
  composerSlashMenu,
  prReviewVerdict,
  rebaseConflictHelper,
  splitDiffAndTriage,
  transcriptSearchAndMeters,
} from "./review.ts"
import { evidenceScenarios } from "./evidence.ts"
import { keepScenarios } from "./keep.ts"
import { richTextScenarios } from "./richText.ts"
import { chatTurnScenarios } from "./chatTurn.ts"
import { insightScenarios } from "./insights.ts"
import { forgeScenarios } from "./agentForge.ts"
import { agentReview, agentReviewWide } from "./agentReview.ts"
import { planScenarios } from "./planFirst.ts"
import { changesCommitted, changesScopes, changesWide } from "./diffScopes.ts"
import { agentTrace, delegatedTrace, agentTraceThinking, restartedTrace } from "./trace.ts"
import { chatVisuals } from "./visuals.ts"
import { liveTurn } from "./liveTurn.ts"
import { leadScenarios } from "./lead.ts"
import { working } from "./working.ts"
import { attention } from "./attention.ts"
import { sidebarStatuses } from "./sidebarStatuses.ts"
import { composerScenarios } from "./composer.ts"
import { presetScenarios } from "./presets.ts"
import {
  homeAllQuiet,
  homeWithEveryProvider,
  homeWithoutProjects,
  homeWithThreads,
  settingsAgentSetup,
  settingsOtherAgents,
  threadStatuses,
} from "./home.ts"
import {
  firstSetup,
  firstSetupNoHistory,
  firstSetupProjects,
  settingsSignIn,
} from "./onboarding.ts"
import { editorSymbolAndMarkdown, shortcutsCheatsheet, workspaceFindReplace } from "./editor.ts"
import {
  mergeAllPassed,
  mergeHeld,
  mergeHeldByFailure,
  mergeWhileChecksRun,
  settingsChat,
  settingsThisComputer,
  watchedUntilGreen,
} from "./merging.ts"
import {
  allowMatchingRule,
  budgetGuardrailBanner,
  permissionRulesAndBudgets,
  repoConfigTrustPanel,
} from "./guardrails.ts"
import {
  composerDollarSkills,
  settingsMcp,
  settingsProjectServers,
  settingsProjectSkills,
  settingsSkills,
  settingsVoice,
  sidebarUpdateAndCommands,
} from "./t3Insights.ts"

export const scenarios: Readonly<Record<string, Scenario>> = {
  ...evidenceScenarios,
  ...keepScenarios,
  ...richTextScenarios,
  ...chatTurnScenarios,
  ...insightScenarios,
  ...forgeScenarios,
  ...composerScenarios,
  ...presetScenarios,
  ...liveTurn,
  ...leadScenarios,
  ...working,
  ...attention,
  ...sidebarStatuses,
  ...planScenarios,
  activity,
  "activity-refused": activityRefused,
  "thread-actions": threadActions,
  "thread-actions-working": threadActionsWorking,
  "thread-actions-no-checkpoint": threadActionsNoCheckpoint,
  "thread-actions-many-files": threadActionsManyFiles,
  "thread-actions-refused": threadActionsRefused,
  home: homeWithThreads,
  "home-all-quiet": homeAllQuiet,
  "home-models": homeWithEveryProvider,
  "home-without-projects": homeWithoutProjects,
  "first-setup": firstSetup,
  "first-setup-projects": firstSetupProjects,
  "first-setup-no-history": firstSetupNoHistory,
  "agent-team": delegatedTrace,
  "agent-restarted": restartedTrace,
  "agent-trace": agentTrace,
  "agent-trace-thinking": agentTraceThinking,
  "chat-visuals": chatVisuals,
  "thread-statuses": threadStatuses,
  "protected-path": protectedPath,
  "terminal-permission": terminalPermission,
  "draft-persistence": draftPersistence,
  "browser-errors-drawer": browserErrorsDrawer,
  "preview-tool-cards": previewToolCards,
  "agent-images": agentImages,
  "agent-image-links": agentImageLinks,
  "settings-tools-preview": settingsToolsPreview,
  "project-checks-settings": projectChecksSettings,
  "checks-bar-and-turn": checksBarAndTurn,
  "agent-secret-gate": agentSecretGate,
  "multi-thread-tools": multiThreadTools,
  "terminal-list-urls": terminalListUrls,
  "terminal-to-chat-and-files": terminalToChatAndFiles,
  "diff-and-toolcard-file-links": diffAndToolcardFileLinks,
  "codeblock-run-and-notes": codeblockRunAndNotes,
  "settings-external-editor": settingsExternalEditor,
  "approval-inbox": approvalInbox,
  "sidebar-telemetry-and-bulk": sidebarTelemetryAndBulk,
  "file-overlap-radar": fileOverlapRadar,
  "split-shelf-layout": splitShelfLayout,
  "composer-slash-menu": composerSlashMenu,
  "split-diff-and-triage": splitDiffAndTriage,
  "two-threads": twoThreads,
  "two-threads-beside": twoThreadsBeside,
  "two-threads-beside-tools": twoThreadsBesideTools,
  "two-threads-asking": twoThreadsAsking,
  "two-threads-question": twoThreadsQuestion,
  "two-threads-terminal": twoThreadsTerminal,
  "changes-scopes": changesScopes,
  "agent-review": agentReview,
  "agent-review-wide": agentReviewWide,
  "changes-committed": changesCommitted,
  "changes-wide": changesWide,
  "commits-diff-and-pr-review": commitsDiffAndPrReview,
  "merge-while-checks-run": mergeWhileChecksRun,
  "merge-all-passed": mergeAllPassed,
  "settings-chat": settingsChat,
  "settings-other-agents": settingsOtherAgents,
  "settings-agent-setup": settingsAgentSetup,
  "settings-sign-in": settingsSignIn,
  "settings-this-computer": settingsThisComputer,
  "merge-held": mergeHeld,
  "merge-held-by-failure": mergeHeldByFailure,
  "pr-review-verdict": prReviewVerdict,
  "rebase-conflict-helper": rebaseConflictHelper,
  "transcript-search-and-meters": transcriptSearchAndMeters,
  "workspace-find-replace": workspaceFindReplace,
  "editor-symbol-and-markdown": editorSymbolAndMarkdown,
  "shortcuts-cheatsheet": shortcutsCheatsheet,
  "repo-config-trust-panel": repoConfigTrustPanel,
  "permission-rules-and-budgets": permissionRulesAndBudgets,
  "allow-matching-rule": allowMatchingRule,
  "budget-guardrail-banner": budgetGuardrailBanner,
  "compare-runs": compareRuns,
  "compare-runs-long": compareRunsLong,
  "compare-runs-working": compareRunsWorking,
  "compare-runs-kept": compareRunsKept,
  "settings-voice": settingsVoice,
  "watched-until-green": watchedUntilGreen,
  "settings-mcp": settingsMcp,
  "settings-project-servers": settingsProjectServers,
  "settings-skills": settingsSkills,
  "settings-project-skills": settingsProjectSkills,
  "sidebar-update-and-commands": sidebarUpdateAndCommands,
  "composer-dollar-skills": composerDollarSkills,
}
