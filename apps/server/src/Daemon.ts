import { NodeHttpServer, NodeServices } from "@effect/platform-node"
import { type ProviderStatus, TOKEN_PARAM } from "@humanity/contracts"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"
import { createServer } from "node:http"
import { AgentRunnerLive } from "./agent/AgentRunnerLive.ts"
import { AuthToken } from "./AuthToken.ts"
import { ClaudeCode } from "./claude/ClaudeCode.ts"
import { ClaudeHistory } from "./claude/ClaudeHistory.ts"
import { Codex } from "./codex/Codex.ts"
import { AddedAgents } from "./acp/AddedAgents.ts"
import { Kiro } from "./kiro/Kiro.ts"
import { Antigravity } from "./antigravity/Antigravity.ts"
import { DatabaseLive } from "./db/Database.ts"
import { DatabaseMaintenance } from "./db/maintenance.ts"
import { CheckpointStore } from "./checkpoints/CheckpointStore.ts"
import { CheckpointRepo } from "./db/CheckpointRepo.ts"
import { AgentCommentRepo } from "./db/AgentCommentRepo.ts"
import { QueueRepo } from "./db/QueueRepo.ts"
import { ScheduleRepo } from "./db/ScheduleRepo.ts"
import { UsageRepo } from "./db/UsageRepo.ts"
import { DecisionRepo } from "./db/DecisionRepo.ts"
import { SessionRepo } from "./db/SessionRepo.ts"
import { HttpApp } from "./http/HttpApp.ts"
import { HumanityMcp } from "./mcp/HumanityMcp.ts"
import { PreviewFiles } from "./preview/PreviewFiles.ts"
import { ForgeTools } from "./forge/agentTools.ts"
import { PreviewBridge } from "./preview/PreviewBridge.ts"
import { PreviewService } from "./preview/PreviewService.ts"
import { AgentSetups } from "./services/AgentSetups.ts"
import { AgentSetupsHandlers } from "./rpc/AgentSetupsHandlers.ts"
import { AddedAgentsHandlers } from "./rpc/AddedAgentsHandlers.ts"
import { AgentClisHandlers } from "./rpc/AgentClisHandlers.ts"
import { AppHandlers } from "./rpc/AppHandlers.ts"
import { ApprovalsHandlers } from "./rpc/ApprovalsHandlers.ts"
import { ExtensionsHandlers } from "./rpc/ExtensionsHandlers.ts"
import { FilesHandlers } from "./rpc/FilesHandlers.ts"
import { GitHandlers } from "./rpc/GitHandlers.ts"
import { GitHubHandlers } from "./rpc/GitHubHandlers.ts"
import { GitLabHandlers } from "./rpc/GitLabHandlers.ts"
import { MemoryHandlers } from "./rpc/MemoryHandlers.ts"
import {
  ActivityHandlers,
  ArenaReviewHandlers,
  BriefingHandlers,
  ImportsHandlers,
  LibraryHandlers,
  LimitHandoffHandlers,
} from "./rpc/InsightsHandlers.ts"
import { PreferencesHandlers } from "./rpc/PreferencesHandlers.ts"
import { PreviewHandlers } from "./rpc/PreviewHandlers.ts"
import { ProjectsHandlers } from "./rpc/ProjectsHandlers.ts"
import { PullRequestsHandlers } from "./rpc/PullRequestsHandlers.ts"
import { SessionsHandlers } from "./rpc/SessionsHandlers.ts"
import { SpeechHandlers } from "./rpc/SpeechHandlers.ts"
import { SystemHandlers } from "./rpc/SystemHandlers.ts"
import { TerminalsHandlers } from "./rpc/TerminalsHandlers.ts"
import { UpdatesHandlers } from "./rpc/UpdatesHandlers.ts"
import { ServerConfig } from "./ServerConfig.ts"
import { AgentCliService } from "./services/AgentCliService.ts"
import { ArenaReviewService } from "./services/ArenaReviewService.ts"
import { BriefingService } from "./services/BriefingService.ts"
import { ImportService } from "./services/ImportService.ts"
import { LibraryService } from "./services/LibraryService.ts"
import { LimitHandoffService } from "./services/LimitHandoffService.ts"
import { ApprovalService } from "./services/ApprovalService.ts"
import { ExtensionsService } from "./services/ExtensionsService.ts"
import { OutsideApps } from "./mcp/OutsideApps.ts"
import { ForgeSync } from "./services/ForgeSync.ts"
import { GitHubService } from "./services/GitHubService.ts"
import { GitHubToken } from "./services/GitHubToken.ts"
import { GitLabService } from "./services/GitLabService.ts"
import { GitLabToken } from "./services/GitLabToken.ts"
import { FileSearchService } from "./services/FileSearchService.ts"
import { FilesService } from "./services/FilesService.ts"
import { GitService } from "./services/GitService.ts"
import { MemoryService } from "./services/MemoryService.ts"
import { MergeChecker } from "./services/MergeChecker.ts"
import { CliUsage } from "./services/CliUsage.ts"
import { CliTranscripts } from "./services/CliTranscripts.ts"
import { HistoryImport } from "./services/HistoryImport.ts"
import { PreferencesService } from "./services/PreferencesService.ts"
import { ProjectService } from "./services/ProjectService.ts"
import { PullRequestFollower } from "./services/PullRequestFollower.ts"
import { PullRequestService } from "./services/PullRequestService.ts"
import { MergedThreads } from "./services/MergedThreads.ts"
import { PullRequestWatches } from "./services/PullRequestWatches.ts"
import { ReadyMerges } from "./services/ReadyMerges.ts"
import { Scheduler } from "./services/Scheduler.ts"
import { SessionEvents } from "./services/SessionEvents.ts"
import { SessionService } from "./services/SessionService.ts"
import { SystemService } from "./services/SystemService.ts"
import { ThreadTelemetry } from "./services/ThreadTelemetry.ts"
import { UpdateService } from "./services/UpdateService.ts"
import { SpeechService } from "./speech/SpeechService.ts"
import { PtyHost } from "./terminal/PtyHost.ts"
import { TerminalService } from "./terminal/TerminalService.ts"
import { ProviderAccounts } from "./services/ProviderAccounts.ts"
import { PresetsHandlers } from "./rpc/PresetsHandlers.ts"
import { PresetService } from "./services/PresetService.ts"
import { ProvidersHandlers } from "./rpc/ProvidersHandlers.ts"

export const Services = Layer.mergeAll(
  Layer.mergeAll(
    HistoryImport.layer,
    FilesService.layer,
    MergeChecker.layer,
    LibraryService.layer,
    ImportService.layer,
    LimitHandoffService.layer,
    ArenaReviewService.layer,
    Scheduler.layer,
    MergedThreads.layer.pipe(
      Layer.provideMerge(ThreadTelemetry.layer),
      Layer.provideMerge(PullRequestFollower.layer),
      Layer.provideMerge(BriefingService.layer),
      Layer.provideMerge(PullRequestService.layer),
      Layer.provideMerge(Layer.mergeAll(ReadyMerges.layer, PullRequestWatches.layer)),
    ),
    UpdateService.layer,
    PreviewFiles.layer,
    SystemService.layer,
    SpeechService.layer.pipe(Layer.provide(FetchHttpClient.layer)),
  ).pipe(
    Layer.provideMerge(ForgeSync.layer),
    Layer.provideMerge(SessionService.layer),
    Layer.provideMerge(
      Layer.mergeAll(PreviewService.layer(), PreviewBridge.layer, ForgeTools.layer),
    ),
    Layer.provideMerge(MemoryService.layer),
    Layer.provideMerge(CheckpointStore.layer),
    Layer.provideMerge(TerminalService.layer()),
    Layer.provideMerge(ApprovalService.layer),
    Layer.provideMerge(Layer.mergeAll(PreferencesService.layer, PresetService.layer)),
    Layer.provideMerge(ProjectService.layer),
    Layer.provideMerge(FileSearchService.layer),
    Layer.provideMerge(GitService.layer),
    Layer.provideMerge(SessionRepo.layer),
    Layer.provideMerge(CheckpointRepo.layer),
    Layer.provideMerge(Layer.mergeAll(QueueRepo.layer, ScheduleRepo.layer, AgentCommentRepo.layer)),
    Layer.provideMerge(CliUsage.layer.pipe(Layer.provideMerge(UsageRepo.layer))),
    Layer.provideMerge(DecisionRepo.layer),
    Layer.provideMerge(SessionEvents.layer),
    Layer.provideMerge(ProviderAccounts.layer),
    Layer.provideMerge(Layer.mergeAll(ExtensionsService.layer, OutsideApps.layer)),
    Layer.provideMerge(AgentCliService.layer),
  ),
)

export const RpcHandlers = Layer.mergeAll(
  ProjectsHandlers,
  GitHandlers,
  GitHubHandlers,
  GitLabHandlers,
  SessionsHandlers,
  FilesHandlers,
  ApprovalsHandlers,
  ProvidersHandlers,
  PreferencesHandlers,
  ExtensionsHandlers,
  PullRequestsHandlers,
  UpdatesHandlers,
  AddedAgentsHandlers,
  AgentSetupsHandlers,
  AgentClisHandlers,
  AppHandlers,
  TerminalsHandlers,
  PreviewHandlers,
  SystemHandlers,
  MemoryHandlers,
  LibraryHandlers,
  PresetsHandlers,
  BriefingHandlers,
  ActivityHandlers,
  ImportsHandlers,
  LimitHandoffHandlers,
  ArenaReviewHandlers,
  SpeechHandlers,
)

export const App = HttpApp.pipe(Layer.provide(RpcHandlers), Layer.provideMerge(Services))

const Banner = Layer.effectDiscard(
  Effect.gen(function* () {
    const config = yield* ServerConfig
    const token = yield* AuthToken
    yield* Effect.logInfo(
      `Humanity daemon listening on http://${config.host}:${config.port} (data: ${config.home})`,
    )
    yield* Effect.sync(() =>
      console.log(`\n  Open Humanity:  ${config.webOrigin}/?${TOKEN_PARAM}=${token.value}\n`),
    )
  }),
)

export const describeClaudeForBanner = (status: ProviderStatus): string => {
  const connection = status.connection
  switch (connection._tag) {
    case "Connected": {
      const who = connection.email === null ? "" : ` (${connection.email})`
      const warning = connection.subscriptionShadowed
        ? " — overrides your Claude subscription; unset it to use your plan"
        : ""
      return `${connection.label}${who}${warning}`
    }
    case "SignedOut":
      return 'not signed in. Run "claude auth login", then open Humanity.'
    case "Unavailable":
      return `unavailable: ${connection.reason.split("\n")[0] ?? ""}`
  }
}

const ClaudeBanner = Layer.effectDiscard(
  Effect.gen(function* () {
    const accounts = yield* ProviderAccounts
    const status = yield* accounts["claude-code"].status({ refresh: false })
    yield* Effect.sync(() => console.log(`  Claude account: ${describeClaudeForBanner(status)}\n`))
  }).pipe(Effect.forkScoped),
)

// An agent connects to this daemon's own MCP server as it starts, so the daemon answers first.
const GoOnAfterRestart = Layer.effectDiscard(
  SessionService.use((sessions) => sessions.goOnAfterRestart).pipe(
    Effect.delay("1 second"),
    Effect.forkScoped,
  ),
)

const GitHubLive = GitHubService.layer.pipe(
  Layer.provide(GitHubToken.layer),
  Layer.provide(FetchHttpClient.layer),
)

const GitLabLive = GitLabService.layer.pipe(
  Layer.provide(GitLabToken.layer),
  Layer.provide(FetchHttpClient.layer),
)

const HttpServerLive = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig
    return NodeHttpServer.layer(createServer, { port: config.port, host: config.host })
  }),
)

export const Daemon = HttpRouter.serve(
  Layer.mergeAll(
    Banner,
    ClaudeBanner,
    GoOnAfterRestart,
    HistoryImport.background,
    CliUsage.background,
    DatabaseMaintenance.background,
  ).pipe(Layer.provideMerge(App)),
  { disableLogger: true },
).pipe(
  Layer.provide(AuthToken.layer),
  Layer.provide(AgentRunnerLive),
  Layer.provide(PtyHost.layer),
  Layer.provide(HumanityMcp.layer),
  Layer.provide(CliTranscripts.layer),
  Layer.provide(ClaudeCode.layer),
  Layer.provide(Codex.layer),
  Layer.provide(AddedAgents.layer),
  Layer.provide(AgentSetups.layer),
  Layer.provide(Kiro.layer),
  Layer.provide(Antigravity.layer),
  Layer.provide(ClaudeHistory.layer),
  Layer.provide(GitHubLive),
  Layer.provide(GitLabLive),
  Layer.provide(HttpServerLive),
  Layer.provide(DatabaseLive),
  Layer.provide(NodeServices.layer),
)
