import {
  type AgentProvider,
  DEFAULT_TERMINAL_PREFERENCES,
  GitHubNotAuthenticated,
  PathNotFound,
  type Project,
  type TerminalInfo,
} from "@humanity/contracts"
import { openSettings } from "@/features/settings/settings"
import { at, project, type Scenario } from "../fixtures.ts"
import { endedStream, failure, type MockHandlers, stream, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"

const signInTerminal: TerminalInfo = {
  id: "term-sign-in" as TerminalInfo["id"],
  owner: { _tag: "Home" },
  ordinal: 1,
  title: null,
  opener: "human",
  shell: "zsh",
  shellName: "zsh",
  cwd: "/home/dana",
  location: "folder",
  state: "running",
  exitCode: null,
  busy: true,
  busySince: at(0),
  lastExitCode: null,
  integration: true,
  urls: [],
  createdAt: at(0),
}

const DAY = -24 * 60
const RECENT = [
  { name: "acme-dashboard", path: "~/code/acme-dashboard", usedAt: at(-120) },
  { name: "billing-service", path: "~/code/billing-service", usedAt: at(DAY) },
  { name: "marketing-site", path: "~/code/marketing-site", usedAt: at(6 * DAY) },
  { name: "dotfiles", path: "~/dotfiles", usedAt: at(21 * DAY) },
]

const REPOS = ["acme/acme-dashboard", "acme/design-tokens", "dana/notes"].map(
  (fullName, index) => ({
    fullName,
    name: fullName.split("/")[1] ?? "",
    owner: fullName.split("/")[0] ?? "",
    description: null,
    private: index !== 1,
    defaultBranch: "main",
    cloneUrl: `https://github.com/${fullName}.git`,
    htmlUrl: `https://github.com/${fullName}`,
    updatedAt: at(index * 3 * DAY - 60),
  }),
)

const FOLDERS = [
  { name: "Documents", isRepository: false },
  { name: "code", isRepository: false },
  { name: "work-api", isRepository: true },
]

/** The first start: signing in works a moment after it is asked for, and any token but "expired" is accepted. */
const firstStart = (signedInTo: ReadonlyArray<AgentProvider>, recent = RECENT): MockHandlers => {
  const connected = new Set<AgentProvider>(signedInTo)
  const projects: Array<Project> = []
  let github = false
  const base = baseHandlers({ projects, sessions: [], views: {} })
  const status = (provider: AgentProvider) => ({
    connection: connected.has(provider)
      ? {
          _tag: "Connected",
          method: "plan",
          label: provider === "codex" ? "ChatGPT Plus" : "Claude Max",
          email: "dana@acme.test",
          organization: null,
          subscriptionShadowed: false,
        }
      : provider === "antigravity"
        ? { _tag: "Unavailable", reason: "agy was not found" }
        : { _tag: "SignedOut" },
    models: [],
    cliVersion: null,
    home: null,
    executable: null,
    checkedAt: at(-1),
  })
  const connection = () => ({
    source: github ? "token" : null,
    cliInstalled: false,
    user: github ? { login: "dana", name: null, avatarUrl: "" } : null,
    problem: null,
  })
  const add = (name: string) => {
    const added = project({ id: `p-${name}`, name })
    projects.push(added)
    return added
  }
  return {
    ...base,
    "Providers.status": (payload: { readonly provider: AgentProvider }) =>
      value(status(payload.provider)),
    "Providers.accounts": (payload: { readonly provider: AgentProvider }) =>
      value([
        {
          id: "default",
          name: "Default login",
          isDefault: true,
          linkedFolder: false,
          active: true,
          status: status(payload.provider),
        },
      ]),
    "Preferences.getHistory": () => value({ importFromCli: true }),
    "Preferences.setHistory": () => value({ importFromCli: false }),
    "Preferences.getTerminal": () => value(DEFAULT_TERMINAL_PREFERENCES),
    "Terminals.shells": () => value([]),
    "Terminals.open": () => value(signInTerminal),
    "Terminals.close": () => value(undefined),
    "Terminals.resize": () => value(undefined),
    "Terminals.ack": () => value(undefined),
    "Terminals.setColors": () => value(undefined),
    "Terminals.write": (payload: { readonly data: string }) => {
      const provider = payload.data.includes("codex") ? "codex" : "claude-code"
      setTimeout(() => connected.add(provider), 2000)
      return value(undefined)
    },
    "Terminals.attach": () =>
      stream({
        _tag: "Snapshot",
        data: "$ claude auth login\r\nOpening your browser to sign in…\r\n",
        seq: 1,
        cols: 80,
        rows: 10,
      }),
    "Projects.list": () => value(projects),
    "Projects.recentFolders": () => value(recent),
    "Projects.listFolders": (payload: { readonly folder: string; readonly prefix: string }) =>
      value(
        payload.folder === "~/"
          ? FOLDERS.filter(({ name }) =>
              name.toLowerCase().startsWith(payload.prefix.toLowerCase()),
            )
          : [],
      ),
    "Projects.addLocal": (payload: { readonly path: string }) =>
      payload.path.includes("missing")
        ? failure(new PathNotFound({ path: payload.path }))
        : value(add(payload.path.split("/").at(-1) ?? "")),
    "Projects.cloneFromGitHub": (payload: { readonly fullName: string }) =>
      endedStream({ _tag: "Cloned", project: add(payload.fullName.split("/")[1] ?? "") }),
    "GitHub.connection": () => value(connection()),
    "GitHub.setToken": (payload: { readonly token: string }) => {
      if (payload.token === "expired") {
        return failure(new GitHubNotAuthenticated({ reason: "rejected" }))
      }
      github = true
      return value(connection())
    },
    "GitHub.listRepos": () => value(REPOS),
    "GitLab.connection": () =>
      value({ ...connection(), user: null, source: null, host: "gitlab.com" }),
  }
}

export const firstSetup: Scenario = {
  path: "/?onboarding=agents",
  handlers: firstStart([]),
}

/** In Settings: Codex is signed out, and so is an added agent that offers two ways in. */
export const settingsSignIn: Scenario = {
  path: "/",
  after: () => openSettings("providers", "codex"),
  handlers: {
    ...firstStart(["claude-code"]),
    "Terminals.watch": () => stream([signInTerminal]),
    "AgentSetups.get": () => value({ variables: [], options: "", models: [], backupModel: null }),
    "AddedAgents.signIn": () => value({ _tag: "InTerminal", terminal: signInTerminal }),
    "AddedAgents.list": () =>
      value([
        {
          id: "opencode",
          name: "OpenCode",
          command: "opencode acp",
          version: "1.1.2",
          newer: null,
          connection: { _tag: "SignedOut" },
          signIns: [
            { id: "browser", name: "In the browser", description: "With your account" },
            { id: "terminal", name: "In a terminal", description: "Pick a provider there" },
          ],
        },
      ]),
  },
}

export const firstSetupProjects: Scenario = {
  path: "/?onboarding=projects",
  handlers: firstStart(["claude-code"]),
}

export const firstSetupNoHistory: Scenario = {
  path: "/?onboarding=projects",
  handlers: firstStart(["codex"], []),
}
