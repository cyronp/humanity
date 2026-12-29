import { templateBlanks } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  blanksLeft,
  nextBlank,
  openBlank,
  settleBlank,
  splitBlanks,
} from "../src/features/library/blanks.ts"

const TEXT = "Review {{branch}} for {{reader}}. Then merge {{branch}}."
const NAMES = ["branch", "reader"]
const [first, reader, last] = templateBlanks(TEXT)

describe("the blanks of a template in the message box", () => {
  it("are only the ones the template brought", () => {
    expect(blanksLeft("Say {{ hello }} to {{branch}}", NAMES)).toHaveLength(1)
    expect(splitBlanks("Go to {{branch}} now", NAMES)).toEqual([
      { kind: "plain", text: "Go to " },
      { kind: "blank", text: "{{branch}}" },
      { kind: "plain", text: " now" },
    ])
  })

  it("follow each other, and go around", () => {
    const blanks = blanksLeft(TEXT, NAMES)
    expect(nextBlank(blanks, { start: 0, end: 0 }, "next")).toEqual(first)
    expect(nextBlank(blanks, first!, "next")).toEqual(reader)
    expect(nextBlank(blanks, last!, "next")).toEqual(first)
    expect(nextBlank(blanks, first!, "previous")).toEqual(last)
    expect(nextBlank([], first!, "next")).toBeUndefined()
  })

  it("take what was written in one of the same name, before or after it", () => {
    const written = TEXT.replace(/\{\{branch\}\}\.$/, "main.")
    expect(settleBlank(written, openBlank(TEXT, last!))).toEqual({
      text: "Review main for {{reader}}. Then merge main.",
      moved: "main".length - "{{branch}}".length,
    })
  })

  it("stay when nothing was written, or the text around changed", () => {
    const open = openBlank(TEXT, first!)
    expect(settleBlank(TEXT, open).text).toBe(TEXT)
    expect(settleBlank(TEXT.replace("{{branch}}", " "), open).moved).toBe(0)
    expect(settleBlank("Something else", open).text).toBe("Something else")
    expect(settleBlank(TEXT, undefined).text).toBe(TEXT)
  })

  it("put what was written in as it is", () => {
    const written = TEXT.replace("{{branch}}", "{{reader}}")
    expect(settleBlank(written, openBlank(TEXT, first!)).text).toBe(
      "Review {{reader}} for {{reader}}. Then merge {{reader}}.",
    )
  })
})
