import type { Extensions, McpServer, Preset, PresetDraft, Skill } from "@humanity/contracts"
import { at, confirmationApproval, type Scenario, session, snapshot } from "../fixtures.ts"
import { type MockHandlers, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./missionControl.ts"
import { ACME, projects } from "./world.ts"

const PRESETS: ReadonlyArray<Preset> = [
  {
    id: "pr-roblox",
    name: "Roblox",
    icon: "gamepad",
    description: "Luau games in Roblox Studio",
    skills: [
      { name: "luau-style", use: "first" },
      { name: "rojo-sync", use: "optional" },
      { name: "old-datastores", use: "optional" },
    ],
    mcpServers: ["roblox-studio"],
    instructions: "Keep server code on the server. Test in Studio before you say it works.",
    updatedAt: at(-60),
  },
  {
    id: "pr-ui",
    name: "UI/UX",
    icon: "palette",
    description: "Screens, components and motion",
    skills: [
      { name: "frontend-design", use: "first" },
      { name: "taste-skill", use: "first" },
      { name: "ui-visual-review", use: "optional" },
    ],
    mcpServers: ["figma"],
    instructions: "",
    updatedAt: at(-50),
  },
]

const skill = (name: string, description: string): Skill => ({
  name,
  description,
  source: "user",
  location: `C:/Users/dev/.agents/skills/${name}`,
  invocation: `/${name}`,
  instructions: null,
  nativeTo: ["claude-code", "codex"],
  enabled: true,
  keptBy: [],
})

const server = (name: string, enabled: boolean): McpServer => ({
  name,
  source: "humanity",
  enabled,
  transport: { _tag: "stdio", command: "npx", args: ["-y", `${name}-mcp`], env: [] },
})

const extensions: Extensions = {
  skills: [
    skill("frontend-design", "Designs distinct, production-ready screens."),
    skill("luau-style", "Writes typed, idiomatic Luau."),
    skill("rojo-sync", "Syncs files between the editor and Studio."),
    skill("taste-skill", "Keeps layouts from looking generic."),
    skill("ui-visual-review", "Captures screens before and after a change."),
  ],
  mcpServers: [server("figma", true), server("roblox-studio", false)],
}

const handlers = (initial: ReadonlyArray<Preset>): MockHandlers => {
  let saved = initial
  return {
    "Extensions.list": () => value(extensions),
    "Presets.list": () => value(saved),
    "Presets.save": ({ preset }: { readonly preset: PresetDraft }) => {
      const made = { ...preset, id: preset.id ?? `pr-${saved.length + 1}`, updatedAt: at(0) }
      saved = [...saved.filter((each) => each.id !== made.id), made]
      return value(made)
    },
    "Presets.remove": ({ id }: { readonly id: string }) => {
      saved = saved.filter((each) => each.id !== id)
      return value(undefined)
    },
  }
}

const scenario = (
  path: string,
  presets: ReadonlyArray<Preset> = PRESETS,
  more: Partial<typeof common> = {},
): Scenario => ({
  path,
  handlers: baseHandlers({
    ...common,
    ...more,
    extra: { ...common.extra, ...handlers(presets) },
  }),
})

const openPresets = () =>
  void import("@/features/settings/settings").then(({ openSettings }) => openSettings("presets"))

const THREAD = "/projects/p-acme/sessions/s-range"

const UI_THREAD = session({
  id: "s-ui",
  projectId: ACME,
  title: "Make the empty states friendlier",
  branch: "humanity/90af-empty-states",
  inWorktree: true,
  preset: { id: "pr-ui", name: "UI/UX", icon: "palette" },
})

export const presetScenarios: Readonly<Record<string, Scenario>> = {
  "presets-home": scenario("/"),
  "presets-home-none": scenario("/", []),
  "presets-home-default": scenario("/", PRESETS, {
    projects: projects.map((project) => ({
      ...project,
      settings: { ...project.settings, defaultPresetId: "pr-ui" },
    })),
  }),
  "settings-presets": { ...scenario(THREAD), after: openPresets },
  "settings-presets-none": { ...scenario(THREAD, []), after: openPresets },
  "presets-thread": {
    path: "/projects/p-acme/sessions/s-ui",
    handlers: baseHandlers({
      ...common,
      sessions: [UI_THREAD, ...common.sessions],
      views: { [UI_THREAD.id]: [snapshot({ session: UI_THREAD, messages: [] })] },
      extra: { ...common.extra, ...handlers(PRESETS) },
    }),
  },
  "presets-approval": scenario(THREAD, PRESETS, {
    sessions: common.sessions.map((each) =>
      each.id === "s-range"
        ? {
            ...each,
            status: "waiting_for_human",
          }
        : each,
    ),
    pending: [
      confirmationApproval({
        id: "c-preset",
        sessionId: "s-range",
        toolUseId: "toolu_preset",
        toolName: "PresetUpdate",
        input: {
          action: "update",
          name: "Roblox",
          about: "Luau games in Roblox Studio",
          skills: [
            { name: "luau-style", use: "first" },
            { name: "rojo-sync", use: "first" },
          ],
          instructions: "Keep server code on the server.\nTest in Studio before you say it works.",
          was: {
            skills: [
              { name: "luau-style", use: "first" },
              { name: "rojo-sync", use: "optional" },
              { name: "old-datastores", use: "optional" },
            ],
            mcp_servers: ["roblox-studio"],
          },
        },
      }),
    ],
  }),
}
