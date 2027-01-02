import type { McpServer, Skill } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  blankEntry,
  buildMcpInput,
  checkSkill,
  draftFromDiscovered,
  draftFromServer,
  EMPTY_DRAFT,
  skillSlug,
} from "@/features/extensions/mcpForm"
import {
  applyInsertion,
  insertAtSelection,
  insertSkill,
  menuScore,
  usableServers,
  usableSkills,
} from "@/features/extensions/prompt"
import { sharing } from "@/features/extensions/SkillsSettings"
import { withTurned } from "@/features/settings/ProjectMcpServers"

describe("inserting into the message box", () => {
  it("puts a skill first, where Claude Code runs slash commands", () => {
    expect(insertSkill("", "/humanity:review-sql")).toEqual({
      text: "/humanity:review-sql ",
      caret: 21,
    })
    expect(insertSkill("  check the migrations", "/deploy")).toEqual({
      text: "/deploy check the migrations",
      caret: 28,
    })
  })

  it("does not repeat the skill the message already starts with", () => {
    expect(insertSkill("/deploy now", "/deploy")).toEqual({ text: "/deploy now", caret: 11 })
    expect(insertSkill("/deploy", "/deploy").text).toBe("/deploy")
    expect(insertSkill("/deployment x", "/deploy").text).toBe("/deploy /deployment x")
  })

  it("ranks the menu by name before description, without fuzzy matches", () => {
    expect(menuScore("docs", [], "")).toBe(1)
    expect(menuScore("docs", [], "do")).toBe(1)
    expect(menuScore("my-docs", [], "docs")).toBe(0.8)
    expect(menuScore("search", ["Searches the docs"], "docs")).toBe(0.4)
    expect(menuScore("deploy", ["Ships the app. Use to deploy."], "docs")).toBe(0)
  })

  it("puts an MCP server at the caret, set apart by spaces", () => {
    expect(insertAtSelection("use to find it", "mcp__docs", 4, 4)).toEqual({
      text: "use mcp__docs to find it",
      caret: 14,
    })
    expect(insertAtSelection("ask", "mcp__docs", 3, 3)).toEqual({
      text: "ask mcp__docs ",
      caret: 14,
    })
    expect(insertAtSelection("use X now", "mcp__docs", 4, 5).text).toBe("use mcp__docs now")
    expect(insertAtSelection("", "mcp__docs", 9, 9)).toEqual({ text: "mcp__docs ", caret: 10 })
  })

  it("picks the rule by what was chosen", () => {
    const selection = { start: 0, end: 0 }
    expect(applyInsertion("hi", { kind: "skill", invocation: "/x" }, selection).text).toBe("/x hi")
    expect(applyInsertion("hi", { kind: "mcp", server: "gh" }, selection).text).toBe("mcp__gh hi")
    expect(
      applyInsertion(
        "fix",
        { kind: "reference", reference: "src/app.ts:12" },
        { start: 3, end: 3 },
      ),
    ).toEqual({ text: "fix src/app.ts:12 ", caret: 18 })
  })
})

describe("the servers of a project", () => {
  const server = { name: "docs", source: "humanity", enabled: true } as const

  it("keeps only what differs from Settings", () => {
    const off = withTurned({ other: true }, server, false)
    expect(off).toEqual({ other: true, docs: false })
    expect(withTurned(off, server, true)).toEqual({ other: true })
  })

  it("offers in a thread only what its agent gets", () => {
    const transport = { _tag: "http", url: "https://docs.dev/mcp", headers: [] } as const
    const all: ReadonlyArray<McpServer> = [
      { ...server, transport },
      { ...server, name: "off-here", transport, inProject: false },
      { ...server, name: "on-here", enabled: false, transport, inProject: true },
      { ...server, name: "broken", transport, problem: "API_KEY is not set." },
    ]
    expect(usableServers(all).map(({ name }) => name)).toEqual(["docs", "on-here"])
  })

  it("says which agents go on reading a skill that is off", () => {
    const skill: Skill = {
      name: "specs",
      description: "",
      source: "user",
      invocation: "Use the specs skill.",
      instructions: null,
      location: "~/.kiro/skills",
      nativeTo: ["kiro"],
      enabled: false,
      keptBy: ["kiro"],
    }
    expect(sharing(skill)).toBe("Off. Kiro still reads it.")
    expect(sharing({ ...skill, keptBy: [] })).toBe("Off")
    expect(usableSkills([skill, { ...skill, inProject: true }])).toHaveLength(1)
  })
})

describe("the MCP server form", () => {
  it("builds a local server, one argument per line", () => {
    const result = buildMcpInput({
      ...EMPTY_DRAFT,
      name: " fs ",
      command: " npx ",
      args: "-y\n\n  @mcp/server-fs  \nC:\\My Folder\n",
      env: [{ ...blankEntry(), name: "TOKEN", value: "abc" }, blankEntry()],
    })
    expect(result).toEqual({
      ok: {
        name: "fs",
        transport: {
          _tag: "stdio",
          command: "npx",
          args: ["-y", "@mcp/server-fs", "C:\\My Folder"],
          env: [{ name: "TOKEN", value: "abc" }],
        },
      },
    })
  })

  it("keeps saved values left empty, and asks for new ones", () => {
    const server: McpServer = {
      name: "gh",
      source: "humanity",
      enabled: true,
      transport: { _tag: "http", url: "https://api.dev/mcp", headers: ["Authorization"] },
    }
    const draft = draftFromServer(server)
    expect(draft.headers.map((entry) => [entry.name, entry.value, entry.saved])).toEqual([
      ["Authorization", "", true],
    ])
    expect(buildMcpInput(draft)).toEqual({
      ok: {
        name: "gh",
        transport: {
          _tag: "http",
          url: "https://api.dev/mcp",
          headers: [{ name: "Authorization", value: null }],
        },
      },
    })
    const unsaved = { ...draft, headers: [{ ...blankEntry(), name: "X-Key" }] }
    expect(buildMcpInput(unsaved)).toEqual({ error: "Enter a value for the header X-Key." })
  })

  it("says what to fix", () => {
    expect(buildMcpInput(EMPTY_DRAFT)).toEqual({ error: "Give the server a name." })
    expect(buildMcpInput({ ...EMPTY_DRAFT, name: "has space", command: "x" })).toHaveProperty(
      "error",
    )
    expect(buildMcpInput({ ...EMPTY_DRAFT, name: "a" })).toHaveProperty("error")
    expect(
      buildMcpInput({ ...EMPTY_DRAFT, name: "a", transport: "http", url: "ftp://x" }),
    ).toHaveProperty("error")
    expect(
      buildMcpInput({
        ...EMPTY_DRAFT,
        name: "a",
        command: "x",
        env: [
          { ...blankEntry(), name: "A", value: "1" },
          { ...blankEntry(), name: "A", value: "2" },
        ],
      }),
    ).toEqual({ error: "The environment variable A is listed twice." })
  })
})

describe("a server found in another agent's config", () => {
  it("is not added until its key is entered", () => {
    const draft = draftFromDiscovered({
      name: "my__search_",
      transport: { _tag: "stdio", command: "search", args: ["--api-key", "<value>"], env: [] },
      valuesToEnter: ["--api-key"],
      sources: [],
    })
    expect(draft.name).toBe("my_search")
    expect(buildMcpInput(draft)).toEqual({ error: "Replace <value> with the key." })
    expect(buildMcpInput({ ...draft, args: "--api-key\nk" })).toMatchObject({
      ok: { name: "my_search", transport: { args: ["--api-key", "k"] } },
    })
  })

  it("cannot take a name that passes for another server", () => {
    for (const name of ["humanity", "github__x", "github_"]) {
      expect(buildMcpInput({ ...EMPTY_DRAFT, name, command: "x" })).toHaveProperty("error")
    }
  })
})

describe("the skill form", () => {
  it("shapes names the way skills need them", () => {
    expect(skillSlug("Review SQL!")).toBe("review-sql")
    expect(skillSlug("  Déploiement — prod ")).toBe("deploiement-prod")
    expect(skillSlug("a".repeat(70))).toHaveLength(64)
  })

  it("needs a name, a description and instructions", () => {
    expect(checkSkill({ name: "Review SQL", description: "x", instructions: "y" })).toHaveProperty(
      "error",
    )
    expect(checkSkill({ name: "review-sql", description: " ", instructions: "y" })).toHaveProperty(
      "error",
    )
    expect(checkSkill({ name: "review-sql", description: "x", instructions: "  " })).toHaveProperty(
      "error",
    )
    expect(
      checkSkill({ name: "review-sql", description: "Reviews\n SQL", instructions: "Do it" }),
    ).toEqual({ ok: { name: "review-sql", description: "Reviews SQL", instructions: "Do it" } })
  })
})
