import { describe, expect, it } from "vitest"
import type { McpServer } from "@humanity/contracts"
import {
  applySkillMention,
  mcpOptions,
  mcpQuery,
  skillQuery,
  slashOptions,
} from "@/features/chat/composerKeys"
import { agentSlashCommands, SLASH_COMMANDS } from "@/features/chat/slashCommands"

describe("$ skill trigger", () => {
  it("detects $ triggers at start and mid-sentence", () => {
    expect(skillQuery("$ui", 3)).toEqual({ query: "ui", start: 0, end: 3 })
    expect(skillQuery("please run $review", 18)).toEqual({ query: "review", start: 11, end: 18 })
    expect(skillQuery("$", 1)).toEqual({ query: "", start: 0, end: 1 })
  })

  it("ignores currency amounts so prices do not open the skill menu", () => {
    expect(skillQuery("costs $5", 8)).toBeUndefined()
    expect(skillQuery("budget is $10k", 14)).toBeUndefined()
    expect(skillQuery("plan is $20/month", 17)).toBeUndefined()
    expect(skillQuery("range $5-10", 11)).toBeUndefined()
    expect(skillQuery("only $9.99", 10)).toBeUndefined()
  })

  it("replaces the $ token cleanly without duplicating trailing spaces", () => {
    const trigger = skillQuery("use $ui here", 7)!
    expect(applySkillMention("use $ui here", trigger, "$ui-visual-review")).toEqual({
      text: "use $ui-visual-review here",
      caret: 22,
    })
  })
})

describe("/ developer slash commands", () => {
  it("ranks developer workflow and thread commands cleanly", () => {
    const options = slashOptions(SLASH_COMMANDS, [], "rev")
    expect(options[0]).toMatchObject({ type: "command", command: { name: "review" } })

    const planOptions = slashOptions(SLASH_COMMANDS, [], "plan")
    expect(planOptions[0]).toMatchObject({ type: "command", command: { name: "plan" } })
  })
})

describe("the servers under /mcp", () => {
  const server = (name: string, url: string): McpServer => ({
    name,
    source: "humanity",
    enabled: true,
    transport: { _tag: "http", url, headers: [] },
  })
  const servers = [
    server("tracker", "https://mcp.linear.app/mcp"),
    server("docs", "https://docs.dev/mcp"),
  ]
  const shown = (query: string) =>
    mcpOptions(servers, query).map((option) =>
      option.type === "server" ? option.server.name : option.type,
    )

  it("opens after the command, and closes once the message goes on", () => {
    expect(mcpQuery("/mcp")).toBeUndefined()
    expect(mcpQuery("/mcp ")).toBe("")
    expect(mcpQuery("/mcp lin")).toBe("lin")
    expect(mcpQuery("/mcp linear then")).toBeUndefined()
    expect(mcpQuery("see /mcp ")).toBeUndefined()
  })

  it("finds a server by its name or address", () => {
    expect(shown("")).toEqual(["docs", "tracker", "mcp-settings"])
    expect(shown("linear")).toEqual(["tracker"])
    expect(shown("man")).toEqual(["mcp-settings"])
    expect(shown("nope")).toEqual([])
  })

  it("is offered as a command", () => {
    expect(slashOptions(SLASH_COMMANDS, [], "mcp")[0]).toMatchObject({ command: { name: "mcp" } })
  })
})

describe("the agent's own commands", () => {
  const command = (name: string) => ({ name, description: `What ${name} does`, hint: "" })
  const offered = agentSlashCommands(
    [command("compact"), command("model"), command("side"), command("btw"), command("tidy")],
    "Claude Code",
    [
      {
        name: "tidy",
        description: "",
        source: "user",
        invocation: "/tidy",
        instructions: null,
        location: "/skills/tidy",
        nativeTo: ["claude-code"],
        enabled: true,
        keptBy: [],
      },
    ],
  )

  it("leave out what Humanity or a skill already offers", () => {
    expect(offered.map(({ name }) => name)).toEqual(["compact"])
  })

  it("are found by name and by agent, and go in as text", () => {
    const all = [...SLASH_COMMANDS, ...offered]
    expect(slashOptions(all, [], "compa")[0]).toMatchObject({
      command: { name: "compact", run: { kind: "prefix", prefix: "/compact " } },
    })
    expect(slashOptions(all, [], "claude code")).toHaveLength(1)
  })
})
