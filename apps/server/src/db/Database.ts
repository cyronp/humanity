import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ServerConfig } from "../ServerConfig.ts"
import { backUpBeforeMigrating } from "../services/backups.ts"
import { reclaimSpaceOnce } from "./maintenance.ts"
import initial from "./migrations/0001_initial.ts"
import sessionModel from "./migrations/0002_session_model.ts"
import sessionAutonomy from "./migrations/0003_session_autonomy.ts"
import attachments from "./migrations/0004_attachments.ts"
import sessionWorktree from "./migrations/0005_session_worktree.ts"
import sessionEffort from "./migrations/0006_session_effort.ts"
import sessionUsage from "./migrations/0007_session_usage.ts"
import preferences from "./migrations/0008_preferences.ts"
import sessionImport from "./migrations/0009_session_import.ts"
import confirmationAnswers from "./migrations/0010_confirmation_answers.ts"
import claudeAccounts from "./migrations/0011_claude_accounts.ts"
import openThreadPolicy from "./migrations/0012_open_thread_policy.ts"
import defaultAutonomy from "./migrations/0013_default_autonomy.ts"
import dropPolicyAndHunkDecisions from "./migrations/0014_drop_policy_and_hunk_decisions.ts"
import projectGitLab from "./migrations/0015_project_gitlab.ts"
import claudeAccountFolder from "./migrations/0016_claude_account_folder.ts"
import sessionProvider from "./migrations/0017_session_provider.ts"
import codexAccounts from "./migrations/0018_codex_accounts.ts"
import kiroAccounts from "./migrations/0019_kiro_accounts.ts"
import messagesBySession from "./migrations/0020_messages_by_session.ts"
import terminals from "./migrations/0021_terminals.ts"
import terminalOwners from "./migrations/0022_terminal_owners.ts"
import antigravityAccounts from "./migrations/0023_antigravity_accounts.ts"
import sessionProviders from "./migrations/0024_session_providers.ts"
import projectSettings from "./migrations/0025_project_settings.ts"
import sessionLineage from "./migrations/0026_session_lineage.ts"
import checkpoints from "./migrations/0027_checkpoints.ts"
import checkpointHead from "./migrations/0028_checkpoint_head.ts"
import searchIndex from "./migrations/0029_search_index.ts"
import usageHistory from "./migrations/0030_usage_history.ts"
import sessionGroups from "./migrations/0031_session_groups.ts"
import handoffSource from "./migrations/0032_handoff_source.ts"
import turnChanges from "./migrations/0033_turn_changes.ts"
import queuedMessages from "./migrations/0034_queued_messages.ts"
import decisions from "./migrations/0035_decisions.ts"
import terminalCommands from "./migrations/0036_terminal_commands.ts"
import organizing from "./migrations/0037_organizing.ts"
import sidebarGroups from "./migrations/0038_sidebar_groups.ts"
import threadMenu from "./migrations/0039_thread_menu.ts"
import cliHandoff from "./migrations/0040_cli_handoff.ts"
import confirmationSecrets from "./migrations/0041_confirmation_secrets.ts"
import queueOrder from "./migrations/0042_queue_order.ts"
import toolCallParent from "./migrations/0043_tool_call_parent.ts"
import readyMerges from "./migrations/0044_ready_merges.ts"
import agentComments from "./migrations/0045_agent_comments.ts"
import planFirst from "./migrations/0046_plan_first.ts"
import cliUsage from "./migrations/0047_cli_usage.ts"
import turnModels from "./migrations/0048_turn_models.ts"
import checkRuns from "./migrations/0049_check_runs.ts"
import arenaVerification from "./migrations/0050_arena_verification.ts"
import mergeSimulations from "./migrations/0051_merge_simulations.ts"
import memories from "./migrations/0052_memories.ts"
import attempts from "./migrations/0053_attempts.ts"
import investigations from "./migrations/0054_investigations.ts"
import captures from "./migrations/0055_captures.ts"
import library from "./migrations/0056_library.ts"
import arenaReviews from "./migrations/0057_arena_reviews.ts"
import workflowTools from "./migrations/0058_workflow_tools.ts"
import performanceIndexes from "./migrations/0059_performance_indexes.ts"
import changeCounts from "./migrations/0060_change_counts.ts"
import scheduledTasks from "./migrations/0061_scheduled_tasks.ts"
import delegations from "./migrations/0064_delegations.ts"
import turnTests from "./migrations/0065_turn_tests.ts"
import presets from "./migrations/0066_presets.ts"
import pullRequestWatches from "./migrations/0067_pull_request_watches.ts"
import receipts from "./migrations/0063_message_receipts.ts"
import scheduledTaskBinding from "./migrations/0062_scheduled_task_binding.ts"

const migrations = {
  "0001_initial": initial,
  "0002_session_model": sessionModel,
  "0003_session_autonomy": sessionAutonomy,
  "0004_attachments": attachments,
  "0005_session_worktree": sessionWorktree,
  "0006_session_effort": sessionEffort,
  "0007_session_usage": sessionUsage,
  "0008_preferences": preferences,
  "0009_session_import": sessionImport,
  "0010_confirmation_answers": confirmationAnswers,
  "0011_claude_accounts": claudeAccounts,
  "0012_open_thread_policy": openThreadPolicy,
  "0013_default_autonomy": defaultAutonomy,
  "0014_drop_policy_and_hunk_decisions": dropPolicyAndHunkDecisions,
  "0015_project_gitlab": projectGitLab,
  "0016_claude_account_folder": claudeAccountFolder,
  "0017_session_provider": sessionProvider,
  "0018_codex_accounts": codexAccounts,
  "0019_kiro_accounts": kiroAccounts,
  "0020_messages_by_session": messagesBySession,
  "0021_terminals": terminals,
  "0022_terminal_owners": terminalOwners,
  "0023_antigravity_accounts": antigravityAccounts,
  "0024_session_providers": sessionProviders,
  "0025_project_settings": projectSettings,
  "0026_session_lineage": sessionLineage,
  "0027_checkpoints": checkpoints,
  "0028_checkpoint_head": checkpointHead,
  "0029_search_index": searchIndex,
  "0030_usage_history": usageHistory,
  "0031_session_groups": sessionGroups,
  "0032_handoff_source": handoffSource,
  "0033_turn_changes": turnChanges,
  "0034_queued_messages": queuedMessages,
  "0035_decisions": decisions,
  "0036_terminal_commands": terminalCommands,
  "0037_organizing": organizing,
  "0038_sidebar_groups": sidebarGroups,
  "0039_thread_menu": threadMenu,
  "0040_cli_handoff": cliHandoff,
  "0041_confirmation_secrets": confirmationSecrets,
  "0042_queue_order": queueOrder,
  "0043_tool_call_parent": toolCallParent,
  "0044_ready_merges": readyMerges,
  "0045_agent_comments": agentComments,
  "0046_plan_first": planFirst,
  "0047_cli_usage": cliUsage,
  "0048_turn_models": turnModels,
  "0049_check_runs": checkRuns,
  "0050_arena_verification": arenaVerification,
  "0051_merge_simulations": mergeSimulations,
  "0052_memories": memories,
  "0053_attempts": attempts,
  "0054_investigations": investigations,
  "0055_captures": captures,
  "0056_library": library,
  "0057_arena_reviews": arenaReviews,
  "0058_workflow_tools": workflowTools,
  "0059_performance_indexes": performanceIndexes,
  "0060_change_counts": changeCounts,
  "0061_scheduled_tasks": scheduledTasks,
  "0062_scheduled_task_binding": scheduledTaskBinding,
  "0063_message_receipts": receipts,
  "0064_delegations": delegations,
  "0065_turn_tests": turnTests,
  "0066_presets": presets,
  "0067_pull_request_watches": pullRequestWatches,
}

const LATEST_MIGRATION = Math.max(
  ...Object.keys(migrations).map((name) => Number.parseInt(name, 10)),
)

const Migrations = SqliteMigrator.layer({ loader: SqliteMigrator.fromRecord(migrations) })

const Pragmas = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`PRAGMA foreign_keys = ON`
    yield* sql`PRAGMA synchronous = NORMAL`
    yield* sql`PRAGMA temp_store = MEMORY`
    yield* sql`PRAGMA cache_size = -32000`
    if (process.platform !== "win32") yield* sql`PRAGMA mmap_size = 268435456`
  }),
)

const ReclaimSpace = Layer.effectDiscard(Effect.flatMap(SqlClient.SqlClient, reclaimSpaceOnce))

const layerFor = (filename: string) =>
  ReclaimSpace.pipe(
    Layer.provideMerge(Layer.mergeAll(Migrations, Pragmas)),
    Layer.provideMerge(SqliteClient.layer({ filename })),
    Layer.orDie,
  )

export const DatabaseLive = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig
    yield* Effect.try(() => backUpBeforeMigrating(config, LATEST_MIGRATION)).pipe(
      Effect.tap((name) =>
        name === undefined
          ? Effect.void
          : Effect.logInfo(`Backed up the database as ${name} before updating it`),
      ),
      Effect.catch((error) =>
        Effect.logError(
          "Could not back up the database before updating it",
          String(error.cause ?? error),
        ),
      ),
    )
    return layerFor(config.databasePath)
  }),
)
