import {
  type AgentProvider,
  type Approval,
  type ThreadTelemetry,
  type BranchPublication,
  type CommitSummary,
  type PullRequestFeed,
  DEFAULT_BROWSER_PREFERENCES,
  DEFAULT_COMPOSER_PREFERENCES,
  DEFAULT_MODEL_INTELLIGENCE,
  DEFAULT_THREAD_PREFERENCES,
  DEFAULT_TOOLS_PREFERENCES,
  DEFAULT_WORKFLOW_PREFERENCES,
  DEFAULT_WRITING_PREFERENCES,
  type DiffScope,
  type FileDiff,
  type LocalServer,
  NO_PINS,
  PAGE_SCROLLBAR,
  type Project,
  type ProviderStatus,
  type Session,
  type SessionEvent,
  type TerminalInfo,
} from "@humanity/contracts"
import { at } from "../fixtures.ts"
import { type MockHandlers, pending, stream, value } from "../mockSocket.ts"

const EVERY_TOOL = Object.fromEntries(
  Object.keys(DEFAULT_WORKFLOW_PREFERENCES).map((tool) => [tool, true]),
)

const CLAUDE_MODELS = [
  {
    value: "opus",
    displayName: "Opus 5.5",
    description: "Most capable for complex work",
    efforts: ["low", "medium", "high", "xhigh", "max"] as const,
    isDefault: true,
  },
  {
    value: "sonnet",
    displayName: "Sonnet 5.5",
    description: "Fast and capable for everyday tasks",
    efforts: ["low", "medium", "high"] as const,
  },
  {
    value: "haiku",
    displayName: "Haiku 5.5",
    description: "Fastest for quick answers",
    efforts: ["low", "medium", "high"] as const,
  },
]

const signedIn = (provider: AgentProvider): ProviderStatus =>
  provider === "claude-code"
    ? {
        connection: {
          _tag: "Connected",
          method: "plan",
          label: "Claude Max",
          email: "dev@acme.test",
          organization: null,
          subscriptionShadowed: false,
        },
        models: CLAUDE_MODELS,
        cliVersion: "3.4.0",
        home: null,
        executable: "C:/Users/dev/.local/bin/claude.exe",
        checkedAt: at(-1),
      }
    : {
        connection: { _tag: "SignedOut" },
        models: [],
        cliVersion: null,
        home: null,
        executable: null,
        checkedAt: at(-1),
      }

export interface BaseOptions {
  readonly projects: ReadonlyArray<Project>
  readonly sessions: ReadonlyArray<Session>
  readonly views: Readonly<Record<string, ReadonlyArray<SessionEvent>>>
  readonly terminals?: Readonly<Record<string, ReadonlyArray<TerminalInfo>>>
  readonly servers?: ReadonlyArray<LocalServer>
  readonly diffs?: Readonly<Record<string, ReadonlyArray<FileDiff>>>
  readonly branchFiles?: ReadonlyArray<FileDiff>
  readonly turnFiles?: ReadonlyArray<FileDiff>
  readonly publication?: Partial<BranchPublication>
  readonly commits?: ReadonlyArray<CommitSummary>
  readonly feed?: Partial<PullRequestFeed>
  readonly files?: ReadonlyArray<string>
  readonly pending?: ReadonlyArray<Approval>
  readonly telemetry?: ReadonlyArray<ThreadTelemetry>
  readonly extra?: MockHandlers
}

export const baseHandlers = (options: BaseOptions): MockHandlers => ({
  "App.events": () => pending,
  "App.schedules": () => value([]),
  "Preview.pageUrl": ({ html }: { readonly html: string }) =>
    value(`data:text/html;charset=utf-8,${encodeURIComponent(html + PAGE_SCROLLBAR)}`),
  "Projects.environment": () => value({ variables: [] }),
  "Projects.discoverChecks": () => value({ suggestions: [] }),
  "Briefing.get": () => value({ acknowledgedAt: null, entries: [] }),
  "Memory.list": () => value({ memories: [], conflicts: [] }),
  "Memory.selection": () => value({ entries: [], text: "", tokens: 0, limitTokens: 1500 }),
  "Memory.deliveries": () => value([]),
  "Memory.decisions": () => value([]),
  "Outcomes.history": () => value({ attempts: [], selections: [] }),
  "Outcomes.preferences": () => value(DEFAULT_MODEL_INTELLIGENCE),
  "Library.bookmarks": () => value([]),
  "Library.templates": () => value([]),
  "Speech.installed": () => value([]),
  "Speech.voiceModels": () =>
    value({ installed: [], nativeAvailable: true, accelerated: true }),
  "Updates.watch": () =>
    stream({
      currentVersion: "0.1.0",
      preferences: { autoCheck: true, track: "stable" },
      state: { _tag: "Idle" },
      tracks: { stable: null, nightly: null },
    }),
  "Activity.forecasts": () => value([]),
  "ArenaReview.list": () => value([]),
  "Captures.evidence": () => value({ captures: [], flows: [], results: [] }),
  "Git.branches": () => value([]),
  "PullRequests.home": () => value(null),
  "Git.simulationCandidates": () => value([]),
  "Git.listSimulations": () => value([]),
  "Projects.list": () => value(options.projects),
  "Projects.icon": () => value(null),
  "Sessions.watchAll": () => stream(options.sessions),
  "Sessions.sidebarGroups": () => value([]),
  "Approvals.watchPending": () => stream(options.pending ?? []),
  "Sessions.watchTelemetry": () => stream(options.telemetry ?? []),
  "Sessions.toolOutput": () => stream([]),
  "Sessions.subscribe": (payload: { readonly sessionId: string }) =>
    stream(...(options.views[payload.sessionId] ?? [])),
  "Files.changes": ({ sessionId }: { readonly sessionId: string }) =>
    value(
      (options.diffs?.[sessionId] ?? []).map((file) => ({
        path: file.filePath,
        previousPath: file.previousPath,
        staged: false,
        unstaged: true,
        kind: (
          { create: "untracked", modify: "modified", delete: "deleted", rename: "renamed" } as const
        )[file.kind],
      })),
    ),
  "Sessions.diff": (payload: { readonly sessionId: string; readonly scope?: DiffScope }) => {
    const { scope = "uncommitted", sessionId } = payload
    const uncommitted = options.diffs?.[sessionId] ?? []
    if (scope === "uncommitted") return value({ base: "HEAD", files: uncommitted })
    return scope === "branch"
      ? value({ base: "origin/main", files: options.branchFiles ?? uncommitted })
      : value({ base: "4be1c20", files: options.turnFiles ?? [] })
  },
  "Providers.status": (payload: { readonly provider: AgentProvider }) =>
    value(signedIn(payload.provider)),
  "Providers.accounts": (payload: { readonly provider: AgentProvider }) =>
    value([
      {
        id: "default",
        name: "Default login",
        isDefault: true,
        linkedFolder: false,
        active: true,
        status: signedIn(payload.provider),
      },
    ]),
  "Preferences.getBrowser": () => value(DEFAULT_BROWSER_PREFERENCES),
  "Preferences.getPinnedDefaults": () => value(NO_PINS),
  "Preferences.getComposer": () => value(DEFAULT_COMPOSER_PREFERENCES),
  "Preferences.getThreads": () => value(DEFAULT_THREAD_PREFERENCES),
  "Preferences.getWriting": () => value(DEFAULT_WRITING_PREFERENCES),
  "Preferences.getWorkflow": () => value(EVERY_TOOL),
  "Preferences.getTools": () => value(DEFAULT_TOOLS_PREFERENCES),
  "Extensions.list": () => value({ mcpServers: [], skills: [] }),
  "Terminals.watch": (payload: {
    readonly owner: { readonly _tag: string; readonly sessionId?: string }
  }) => stream(options.terminals?.[payload.owner.sessionId ?? ""] ?? []),
  "Preview.servers": () => stream(options.servers ?? []),
  "Preview.agentRequests": () => pending,
  "Files.list": () => value({ files: options.files ?? [] }),
  "Sessions.commits": () =>
    value({ branch: "main", base: "main", commits: options.commits ?? [], more: false }),
  "PullRequests.syncStatus": () =>
    value({
      branch: options.publication?.branch ?? "main",
      hasRemote: true,
      target: "origin/main",
      pushes: true,
      behind: 0,
      ahead: 0,
      fetchedAt: at(-1),
      fetchError: null,
    }),
  "PullRequests.watch": () =>
    stream({
      pullRequest: null,
      checks: [],
      comments: [],
      fetchedAt: at(-1),
      problem: null,
      pausedUntil: null,
      needsToken: false,
      mergeWhenReady: null,
      ...options.feed,
    }),
  "PullRequests.publication": ({ sessionId }: { readonly sessionId: string }) =>
    value({
      forge: "github",
      branch: "main",
      checkedOut: options.publication?.branch ?? "main",
      defaultBranch: "main",
      upstream: "origin/main",
      ahead: 0,
      behind: 0,
      uncommitted: options.diffs?.[sessionId]?.length ?? 0,
      ...options.publication,
    }),
  ...options.extra,
})
