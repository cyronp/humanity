import { describe, expect, it } from "vitest"
import type { ChatMessage, Skill } from "@humanity/contracts"
import {
  applySlashSkill,
  promptHistory,
  rankSkills,
  slashQuery,
  stepHistory,
} from "../src/features/chat/composerKeys.ts"

const skill = (name: string, description: string): Skill =>
  ({
    name,
    description,
    source: "humanity",
    invocation: `/${name}`,
    location: "plugin/skills",
  }) as unknown as Skill

describe("the slash menu", () => {
  it("opens only while the first word is a slash command", () => {
    expect(slashQuery("/rev", 4)).toBe("rev")
    expect(slashQuery("/", 1)).toBe("")
    expect(slashQuery("/review now", 11)).toBeUndefined()
    expect(slashQuery("hi /x", 5)).toBeUndefined()
    expect(slashQuery("/x", 0)).toBeUndefined()
  })

  it("ranks names first, then descriptions", () => {
    const skills = [
      skill("deploy", "Ship to staging"),
      skill("review", "Review the diff"),
      skill("preview", "Open the page"),
    ]
    expect(rankSkills(skills, "rev").map((each) => each.name)).toEqual(["review", "preview"])
    expect(rankSkills(skills, "staging").map((each) => each.name)).toEqual(["deploy"])
  })

  it("replaces the typed command and keeps the rest", () => {
    expect(applySlashSkill("/rev", "/review")).toEqual({ text: "/review ", caret: 8 })
    expect(applySlashSkill("/rev the auth code", "/review")).toEqual({
      text: "/review the auth code",
      caret: 8,
    })
  })
})

describe("prompt history", () => {
  const message = (tag: "user" | "other", text: string) =>
    ({
      content: tag === "user" ? { _tag: "user", text } : { _tag: "other" },
    }) as unknown as ChatMessage

  it("lists the human's prompts once in a row", () => {
    expect(
      promptHistory([
        message("user", "a"),
        message("other", ""),
        message("user", "a"),
        message("user", "b"),
      ]),
    ).toEqual(["a", "b"])
  })

  it("walks back and forth, ending on an empty box", () => {
    const history = ["one", "two"]
    expect(stepHistory(history, undefined, "older")).toEqual({ cursor: 1, text: "two" })
    expect(stepHistory(history, 1, "older")).toEqual({ cursor: 0, text: "one" })
    expect(stepHistory(history, 0, "older")).toEqual({ cursor: 0, text: "one" })
    expect(stepHistory(history, 0, "newer")).toEqual({ cursor: 1, text: "two" })
    expect(stepHistory(history, 1, "newer")).toEqual({ cursor: undefined, text: "" })
    expect(stepHistory(history, undefined, "newer")).toBeUndefined()
    expect(stepHistory([], undefined, "older")).toBeUndefined()
  })
})
