import {
  ActivityRpcs,
  ArenaReviewRpcs,
  BriefingRpcs,
  HandoffRpcs,
  ImportsRpcs,
} from "./rpc/Insights.ts"
import { LibraryRpcs } from "./rpc/Library.ts"
import { MemoryRpcs } from "./rpc/Memory.ts"
import { AddedAgentsRpcs } from "./rpc/AddedAgents.ts"
import { AgentClisRpcs } from "./rpc/AgentClis.ts"
import { AgentSetupsRpcs } from "./rpc/AgentSetups.ts"
import { AppRpcs } from "./rpc/App.ts"
import { ApprovalsRpcs } from "./rpc/Approvals.ts"
import { ExtensionsRpcs } from "./rpc/Extensions.ts"
import { FilesRpcs } from "./rpc/Files.ts"
import { GitRpcs } from "./rpc/Git.ts"
import { GitHubRpcs } from "./rpc/GitHub.ts"
import { GitLabRpcs } from "./rpc/GitLab.ts"
import { PreferencesRpcs } from "./rpc/Preferences.ts"
import { PresetsRpcs } from "./rpc/Presets.ts"
import { PreviewRpcs } from "./rpc/Preview.ts"
import { ProjectsRpcs } from "./rpc/Projects.ts"
import { ProvidersRpcs } from "./rpc/Providers.ts"
import { PullRequestsRpcs } from "./rpc/PullRequests.ts"
import { SessionsRpcs } from "./rpc/Sessions.ts"
import { SpeechRpcs } from "./rpc/Speech.ts"
import { SystemRpcs } from "./rpc/System.ts"
import { TerminalsRpcs } from "./rpc/Terminals.ts"
import { UpdatesRpcs } from "./rpc/Updates.ts"

export const HumanityRpcs = ProjectsRpcs.merge(
  GitRpcs,
  GitHubRpcs,
  GitLabRpcs,
  SessionsRpcs,
  FilesRpcs,
  ApprovalsRpcs,
  ProvidersRpcs,
  PreferencesRpcs,
  ExtensionsRpcs,
  PullRequestsRpcs,
  UpdatesRpcs,
  AddedAgentsRpcs,
  AgentClisRpcs,
  AgentSetupsRpcs,
  AppRpcs,
  TerminalsRpcs,
  PreviewRpcs,
  SystemRpcs,
  MemoryRpcs,
  LibraryRpcs,
  PresetsRpcs,
  BriefingRpcs,
  ActivityRpcs,
  ImportsRpcs,
  HandoffRpcs,
  ArenaReviewRpcs,
  SpeechRpcs,
)

export const RPC_PATH = "/rpc"

export const TOKEN_PARAM = "token"

export const DEFAULT_DAEMON_PORT = 7420

export const DEFAULT_DESKTOP_PORT = 7421
