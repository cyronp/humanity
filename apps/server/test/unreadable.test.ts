import { describe, expect, it } from "vitest"
import { shapeOf } from "../src/agent/unreadable.ts"

describe("the shape of what an agent sent", () => {
  it("names its fields and kinds, and nothing it says", () => {
    const sent = {
      method: "item/started",
      item: { id: 7, text: "my secret plan", files: { "/home/me/diary.txt": "gone" }, none: null },
      list: [{ token: "sk-1" }, { token: "sk-2" }],
      empty: [],
    }
    expect(shapeOf(sent)).toEqual({
      method: "string",
      item: { id: "number", text: "string", files: { "…": "string" }, none: "null" },
      list: [{ token: "string" }],
      empty: "array",
    })
    expect(shapeOf("only text")).toBe("string")
  })
})
