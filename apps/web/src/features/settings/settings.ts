import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { SETTINGS_INDEX } from "./settingsIndex.ts"

export const SETTINGS_SECTIONS = [
  "usage",
  "outcomes",
  "decisions",
  "memory",
  "general",
  "workflow",
  "chat",
  "voice",
  "editor",
  "terminal",
  "browser",
  "providers",
  "tools",
  "mcp",
  "skills",
  "templates",
  "projects",
  "repositories",
  "commits",
  "data",
  "updates",
  "about",
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export const SECTION_GROUPS: ReadonlyArray<{
  readonly label?: string
  readonly sections: ReadonlyArray<SettingsSection>
}> = [
  { label: "Activity", sections: ["usage", "outcomes", "decisions", "memory"] },
  { label: "App", sections: ["general", "workflow", "chat", "voice", "editor", "terminal", "browser"] },
  { label: "Agent", sections: ["providers", "tools", "mcp", "skills", "templates"] },
  { label: "Workspace", sections: ["projects", "repositories", "commits"] },
  { label: "Humanity", sections: ["data", "updates", "about"] },
]

export const SECTION_INFO: Record<
  SettingsSection,
  {
    readonly label: string
    readonly keywords: ReadonlyArray<string>
  }
> = {
  usage: {
    label: "Usage",
    keywords: ["tokens", "cost", "spend", "plan limits", "dashboard"],
  },
  outcomes: {
    label: "Outcomes",
    keywords: ["models", "success", "compare", "statistics"],
  },
  decisions: {
    label: "Decisions",
    keywords: [
      "audit",
      "log",
      "history",
      "allowed",
      "denied",
      "export csv",
      "architecture",
      "rationale",
    ],
  },
  memory: {
    label: "Memory",
    keywords: ["remember", "conventions", "preferences", "notes", "rules", "export", "import"],
  },
  general: {
    label: "General",
    keywords: [
      "theme",
      "appearance",
      "dark mode",
      "light mode",
      "system",
      "color scheme",
      "color theme",
      "colors",
      "palette",
      "interface size",
      "zoom",
      "scale",
      "code theme",
      "syntax",
      "notifications",
      "sound",
      "alerts",
    ],
  },
  workflow: {
    label: "Workflow",
    keywords: ["optional tools", "features", "turn off", "disable"],
  },
  chat: {
    label: "Chat",
    keywords: [
      "new threads",
      "default model",
      "reasoning effort",
      "permissions",
      "autonomy",
      "composer",
      "enter",
      "send",
      "thinking",
      "tool calls",
      "expanded",
    ],
  },
  voice: {
    label: "Voice",
    keywords: [
      "dictation",
      "speech",
      "microphone",
      "transcription",
      "whisper",
      "parakeet",
      "moonshine",
      "canary",
      "cohere",
      "tinyasr",
      "voice model",
      "language",
    ],
  },
  editor: {
    label: "Editor",
    keywords: [
      "files",
      "code",
      "auto save",
      "autosave",
      "save",
      "font",
      "font size",
      "tab size",
      "tabs",
      "spaces",
      "indentation",
      "word wrap",
      "wrap",
      "line numbers",
      "icons",
      "file icons",
    ],
  },
  terminal: {
    label: "Terminal",
    keywords: [
      "shell",
      "powershell",
      "bash",
      "zsh",
      "fish",
      "font",
      "font size",
      "line height",
      "cursor",
      "scrollback",
      "console",
      "copy",
      "paste",
      "gpu",
      "webgl",
      "shell integration",
    ],
  },
  browser: {
    label: "Browser",
    keywords: [
      "preview",
      "localhost",
      "links",
      "web",
      "devices",
      "zoom",
      "appearance",
      "cookies",
      "cache",
      "recordings",
    ],
  },
  providers: {
    label: "Providers",
    keywords: [
      "accounts",
      "claude code",
      "codex",
      "chatgpt",
      "login",
      "sign in",
      "subscription",
      "plan",
      "api key",
      "cli path",
      "executable",
      "history",
      "import",
    ],
  },
  tools: {
    label: "Tools",
    keywords: ["humanity tools", "terminals", "open thread", "tokens", "context", "mcp"],
  },
  repositories: {
    label: "Repositories",
    keywords: [
      "github",
      "gitlab",
      "gh",
      "glab",
      "cli",
      "token",
      "clone",
      "sign in",
      "self-hosted",
      "fetch",
      "sync",
    ],
  },
  commits: {
    label: "Commits",
    keywords: [
      "commit message",
      "pull request",
      "description",
      "ai",
      "sparkles",
      "generate",
      "write",
      "model",
      "effort",
      "reasoning",
    ],
  },
  projects: {
    label: "Projects",
    keywords: [
      "permissions",
      "autonomy",
      "auto mode",
      "new threads",
      "remove",
      "folder",
      "rename",
      "worktree",
      "setup script",
      "branch prefix",
      "merge",
      "pull request",
      "draft",
      "default model",
    ],
  },
  mcp: {
    label: "MCP",
    keywords: ["model context protocol", "servers", "tools", "integrations", "extensions"],
  },
  skills: {
    label: "Skills",
    keywords: ["slash commands", "instructions", "know-how", "extensions"],
  },
  templates: {
    label: "Templates",
    keywords: ["prompts", "saved", "reuse", "blanks", "variables"],
  },
  updates: {
    label: "Updates",
    keywords: ["version", "upgrade", "nightly", "stable", "release", "download", "install"],
  },
  data: {
    label: "Data",
    keywords: [
      "export",
      "import",
      "backup",
      "backups",
      "restore",
      "settings file",
      "transfer",
      "another computer",
    ],
  },
  about: {
    label: "About",
    keywords: [
      "version",
      "release",
      "onboarding",
      "help",
      "how humanity works",
      "tour",
      "data folder",
      "diagnostics",
      "report an issue",
      "docs",
    ],
  },
}

export const matchSections = (query: string): ReadonlyArray<SettingsSection> => {
  const needle = query.trim().toLowerCase()
  if (needle === "") return SETTINGS_SECTIONS
  return SETTINGS_SECTIONS.filter((section) => {
    const { label, keywords } = SECTION_INFO[section]
    const settings = SETTINGS_INDEX.filter((entry) => entry.section === section)
    return [label, ...keywords, ...settings.map((entry) => entry.label)].some((word) =>
      word.toLowerCase().includes(needle),
    )
  })
}

const wordsOf = (text: string): ReadonlyArray<string> =>
  text
    .toLowerCase()
    .split(/[\s,/·]+/)
    .filter((word) => word !== "")

/** The settings whose page, name or keywords hold a word starting with each word of the search. */
export const matchSettings = (query: string): ReadonlyMap<SettingsSection, ReadonlySet<string>> => {
  const needles = wordsOf(query)
  const found = new Map<SettingsSection, Set<string>>()
  if (needles.length === 0) return found
  for (const section of SETTINGS_SECTIONS) {
    for (const { section: owner, label, keywords = [] } of SETTINGS_INDEX) {
      if (owner !== section) continue
      const words = wordsOf([SECTION_INFO[section].label, label, ...keywords].join(" "))
      if (!needles.every((needle) => words.some((word) => word.startsWith(needle)))) continue
      const labels = found.get(section) ?? new Set()
      found.set(section, labels.add(label))
    }
  }
  return found
}

interface SettingsState {
  readonly open: boolean
  readonly section: SettingsSection
  readonly items: Partial<Record<SettingsSection, string>>
  readonly focus?: { readonly label: string; readonly nonce: number } | undefined
}

const stateAtom = Atom.make<SettingsState>({ open: false, section: "general", items: {} }).pipe(
  Atom.keepAlive,
)

const update = (change: (state: SettingsState) => SettingsState): void =>
  registry.update(stateAtom, change)

export const openSettings = (section?: SettingsSection, item?: string): void =>
  update((state) => {
    const shown = section ?? state.section
    return {
      open: true,
      section: shown,
      items: item === undefined ? state.items : { ...state.items, [shown]: item },
    }
  })

let focusNonce = 0

export const openSetting = (section: SettingsSection, label: string, item?: string): void =>
  update((state) => ({
    open: true,
    section,
    items: item === undefined ? state.items : { ...state.items, [section]: item },
    focus: { label, nonce: ++focusNonce },
  }))

export const closeSettings = (): void =>
  update((state) => ({ ...state, open: false, focus: undefined }))

export const selectSettingsItem = (section: SettingsSection, item: string): void =>
  update((state) => ({ ...state, items: { ...state.items, [section]: item } }))

export const useSettings = (): SettingsState => useAtomValue(stateAtom)
