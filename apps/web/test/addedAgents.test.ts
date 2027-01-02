import type { Session } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { threadDefaults } from "@/features/home/threadDefaults"
import { agentLine } from "@/features/providers/AddedAgents"
import { agentMark, agentName } from "@/features/providers/ProviderIcon"
import { pickerModels, staysWithAgent } from "@/features/providers/models"

const thread = { provider: "acp", model: "goose/fast", accountId: "goose" } as const

describe("an agent the human added", () => {
  it("stays the thread's agent only while the model is one of its own", () => {
    expect(staysWithAgent(thread, { provider: "acp", model: "goose/deep" })).toBe(true)
    expect(staysWithAgent(thread, { provider: "acp", model: "other/fast" })).toBe(false)
    expect(staysWithAgent(thread, { provider: "codex", model: null })).toBe(false)
  })

  it("has no row for a default model that belongs to no agent", () => {
    expect(pickerModels("acp", [])).toEqual([])
  })

  it("starts the next thread on another provider once it is removed", () => {
    const last = { provider: "acp", model: "goose/fast", effort: null } as Session
    expect(threadDefaults([last], { acp: [{ value: "goose/fast" }] }).provider).toBe("acp")
    expect(threadDefaults([last], { acp: [{ value: "other" }] })).toMatchObject({
      provider: "claude-code",
      model: null,
    })
  })

  it("says whether it is ready", () => {
    const agent = {
      id: "goose",
      name: "Goose",
      command: "goose acp",
      version: "1.2.3",
      newer: null,
      signIns: [],
    }
    expect(agentLine({ ...agent, connection: { _tag: "SignedOut" } })).toContain("in a terminal")
    const signIns = [{ id: "web", name: "Browser", description: "" }]
    expect(agentLine({ ...agent, signIns, connection: { _tag: "SignedOut" } })).toBe(
      "Not signed in",
    )
    expect(
      agentLine({ ...agent, connection: { _tag: "Unavailable", reason: "It was not found." } }),
    ).toBe("It was not found.")
  })

  it("has its maker's mark when it is well known, however it was added", () => {
    expect(agentMark("github-copilot-cli/gpt-sol")?.title).toBe("GitHub Copilot")
    expect(agentMark("my-goose")?.title).toBe("goose")
    expect(agentMark("cursory")).toBeUndefined()
    expect(agentName("acp", "my-tool/fast")).toBe("my-tool")
    expect(agentName("codex", "goose")).toBe("Codex")
  })
})
