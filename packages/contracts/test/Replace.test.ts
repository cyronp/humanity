import { describe, expect, it } from "vitest"
import { replaceInText, replacePattern } from "../src/domain/Files.ts"

const literal = { caseSensitive: false, wholeWord: false, regex: false }

describe("replaceInText", () => {
  it("replaces literal text, keeping each line's ending", () => {
    expect(
      replaceInText("Total\r\ntotal\nsubtotal", { ...literal, query: "total" }, "sum"),
    ).toEqual({ content: "sum\r\nsum\nsubsum", count: 3 })
  })

  it("respects case and whole words", () => {
    expect(
      replaceInText(
        "total subtotal Total",
        { ...literal, query: "total", caseSensitive: true, wholeWord: true },
        "sum",
      ),
    ).toEqual({ content: "sum subtotal Total", count: 1 })
  })

  it("fills regex groups and keeps a literal dollar outside regex mode", () => {
    expect(
      replaceInText("a=1 b=2", { ...literal, query: "(\\w)=(\\d)", regex: true }, "$2=$1$$"),
    ).toEqual({ content: "1=a$ 2=b$", count: 2 })
    expect(replaceInText("price", { ...literal, query: "price" }, "$1 cost")).toEqual({
      content: "$1 cost",
      count: 1,
    })
  })

  it("refuses an empty match or a broken pattern", () => {
    expect(replacePattern({ ...literal, query: "x*", regex: true })).toBeUndefined()
    expect(replacePattern({ ...literal, query: "(", regex: true })).toBeUndefined()
    expect(replaceInText("abc", { ...literal, query: "" }, "z")).toEqual({
      content: "abc",
      count: 0,
    })
  })
})
