import type { Skill } from "@humanity/contracts"
import { openSettings } from "@/features/settings/settings"
import { writeComposerDraft } from "@/features/session/drafts"
import { assistantText, at, type Scenario, session, snapshot, userText } from "../fixtures.ts"
import { stream, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const ID = "s-insights"

const current = session({
  id: ID,
  projectId: ACME,
  title: "Polish Voice, MCP, and composer commands",
  branch: "main",
  updatedAt: at(-1),
})

const baseView = snapshot({
  session: current,
  messages: [
    userText(ID, "Review the new voice model catalog and MCP discovery setup.", -12),
    assistantText(
      ID,
      "The dedicated Voice tab now ranks local GGUF models with recommendation badges, and MCP discovers servers from Claude Code, Codex, Kiro, and Antigravity.",
      -5,
    ),
  ],
  contextUsed: 42_000,
})

const baseScenario = (extra: Parameters<typeof baseHandlers>[0]["extra"]): Scenario => ({
  path: `/projects/${ACME}/sessions/${ID}`,
  handlers: baseHandlers({
    projects,
    sessions: [current, ...backgroundThreads],
    views: { [ID]: [baseView] },
    extra: {
      "Sessions.budget": () => value(null),
      "Sessions.refreshUsage": () => value(undefined),
      "Sessions.otherAccountsUsage": () => value([]),
      ...extra,
    },
  }),
})

export const settingsVoice: Scenario = {
  ...baseScenario({
    "Speech.installed": () => value(["en-ru-uk"]),
    "Speech.voiceModels": () =>
      value({
        installed: ["handy-computer/parakeet-unified-en-0.6b-gguf"],
        nativeAvailable: true,
        accelerated: true,
      }),
  }),
  after: () => openSettings("voice"),
}

export const settingsMcp: Scenario = {
  ...baseScenario({
    "App.outsideApps": () =>
      value([
        {
          id: "o1",
          name: "Claude desktop",
          createdAt: "2026-12-20T09:00:00.000Z",
          lastUsedAt: new Date(Date.now() - 8 * 60_000).toISOString(),
        },
      ]),
    "App.addOutsideApp": ({ name }: { readonly name: string }) =>
      value({
        app: { id: "o2", name, createdAt: new Date().toISOString(), lastUsedAt: null },
        url: "http://127.0.0.1:7420/mcp/apps",
        key: "example-key-shown-once",
      }),
    "Extensions.signInMcpServer": () => value("https://linear.example/authorize"),
    "Extensions.checkMcpServer": ({ name }: { readonly name: string }) =>
      value(
        name === "linear"
          ? { _tag: "NeedsSignIn", offered: true }
          : { _tag: "Connected", tools: 41 },
      ),
    "Extensions.list": () =>
      value({
        mcpServers: [
          {
            signedIn: true,
            name: "github",
            source: "humanity",
            enabled: true,
            transport: {
              _tag: "http",
              url: "https://api.githubcopilot.com/mcp/",
              headers: [],
            },
          },
          {
            name: "linear",
            source: "humanity",
            enabled: true,
            transport: {
              _tag: "http",
              url: "https://mcp.linear.app/mcp",
              headers: [],
            },
          },
          {
            name: "browser",
            source: "humanity",
            enabled: true,
            transport: { _tag: "stdio", command: "npx", args: ["-y", "browser-mcp"], env: [] },
          },
          {
            name: "analytics",
            source: "humanity",
            enabled: true,
            problem: "ANALYTICS_TOKEN is not set where Humanity runs.",
            transport: {
              _tag: "stdio",
              command: "npx",
              args: ["-y", "analytics-mcp"],
              env: ["ANALYTICS_TOKEN"],
            },
          },
          {
            name: "playwright",
            source: "project",
            enabled: false,
            transport: {
              _tag: "stdio",
              command: "npx",
              args: ["-y", "@playwright/mcp@latest"],
              env: [],
            },
          },
        ],
        discoveredMcpServers: [
          {
            name: "supabase",
            transport: {
              _tag: "http",
              url: "https://mcp.supabase.com/mcp",
              headers: ["Authorization"],
            },
            valuesToEnter: ["Authorization"],
            headerValues: { Authorization: "" },
            sources: [
              { agent: "Claude Code", file: "~/.claude.json" },
              { agent: "Codex", file: "~/.codex/config.toml" },
            ],
          },
          {
            name: "postgres",
            transport: {
              _tag: "stdio",
              command: "npx",
              args: ["-y", "@modelcontextprotocol/server-postgres", "postgresql://localhost/app"],
              env: [],
            },
            valuesToEnter: [],
            envValues: {},
            sources: [{ agent: "Antigravity", file: "~/.gemini/antigravity/mcp_config.json" }],
          },
          {
            name: "figma",
            transport: {
              _tag: "http",
              url: "https://mcp.figma.com/mcp",
              headers: [],
            },
            valuesToEnter: [],
            headerValues: {},
            sources: [{ agent: "Cursor", file: "~/.cursor/mcp.json" }],
          },
          {
            name: "sentry",
            transport: {
              _tag: "http",
              url: "https://mcp.sentry.dev/mcp",
              headers: [],
            },
            valuesToEnter: [],
            headerValues: {},
            sources: [{ agent: "Kiro", file: "~/.kiro/settings/mcp.json" }],
          },
        ],
        skills: [],
      }),
  }),
  after: () => openSettings("mcp"),
}

export const settingsProjectServers: Scenario = {
  ...settingsMcp,
  after: () => openSettings("projects"),
}

export const sidebarUpdateAndCommands: Scenario = {
  ...baseScenario({
    "Updates.watch": () =>
      stream({
        currentVersion: "0.1.0",
        preferences: { autoCheck: true, track: "stable" },
        state: { _tag: "Available", version: "0.2.0", checkedAt: at(-1) },
        tracks: {
          stable: {
            track: "stable",
            version: "0.2.0",
            name: "Humanity v0.2.0",
            publishedAt: at(-60),
            url: "https://github.com/cyronp/humanity/releases/tag/v0.2.0",
            hasUpdate: true,
          },
          nightly: {
            track: "nightly",
            version: "Humanity Nightly 2026-12-31",
            name: "Humanity Nightly 2026-12-31",
            publishedAt: at(-10),
            url: "https://github.com/cyronp/humanity/releases/tag/nightly",
            hasUpdate: true,
          },
        },
      }),
  }),
  before: () =>
    writeComposerDraft(ID, {
      text: "/",
      chosen: [],
      attachments: [],
      blocks: [],
    }),
}

export const composerDollarSkills: Scenario = {
  ...baseScenario({
    "Extensions.list": () =>
      value({
        mcpServers: [],
        skills: [
          {
            name: "ui-visual-review",
            description: "Capture deterministic screenshots before/after UI changes.",
            source: "project",
            invocation: "/ui-visual-review",
            instructions: null,
            location: ".agents/skills",
            nativeTo: ["codex", "antigravity"],
            enabled: true,
            keptBy: [],
          },
          {
            name: "security-audit",
            description: "Audit changes for ReDoS, injection, and secret exposure.",
            source: "humanity",
            invocation: "/humanity:security-audit",
            instructions: null,
            location: "Humanity",
            nativeTo: ["claude-code"],
            enabled: true,
            keptBy: [],
          },
          {
            name: "effect-patterns",
            description: "Idiomatic Effect 4 services, layers, and typed error channels.",
            source: "user",
            invocation: "Use the effect-patterns skill.",
            instructions: null,
            location: "~/.claude/skills",
            nativeTo: ["claude-code"],
            enabled: true,
            keptBy: [],
          },
        ],
      }),
  }),
  before: () =>
    writeComposerDraft(ID, {
      text: "Please check this layout using $",
      chosen: [],
      attachments: [],
      blocks: [],
    }),
}

const skill = (
  name: string,
  description: string,
  more: Partial<Skill> & Pick<Skill, "source" | "location" | "nativeTo">,
): Skill => ({
  name,
  description,
  invocation: more.source === "humanity" ? `/humanity:${name}` : `Use the ${name} skill.`,
  instructions: more.source === "humanity" ? "" : null,
  enabled: true,
  keptBy: [],
  ...more,
})

/** Two skills off: one everywhere, one that Kiro goes on reading. */
export const settingsSkills: Scenario = {
  ...baseScenario({
    "Extensions.list": () =>
      value({
        mcpServers: [],
        skills: [
          skill("review-sql", "Reviews SQL queries for missing indexes.", {
            source: "humanity",
            location: "Humanity",
            nativeTo: ["claude-code"],
          }),
          skill("release-notes", "Writes release notes from merged pull requests.", {
            source: "humanity",
            location: "Humanity",
            nativeTo: ["claude-code"],
            enabled: false,
          }),
          skill("frontend", "Builds interfaces that follow the design system.", {
            source: "user",
            location: "~/.claude/skills",
            nativeTo: ["claude-code"],
          }),
          skill("specs", "Writes a spec before the code.", {
            source: "user",
            location: "~/.kiro/skills",
            nativeTo: ["kiro"],
            keptBy: ["kiro"],
            enabled: false,
          }),
        ],
      }),
  }),
  after: () => openSettings("skills"),
}

export const settingsProjectSkills: Scenario = {
  ...settingsSkills,
  after: () => openSettings("projects"),
}
