import { describe, expect, it } from "vitest"
import {
  draftTokens,
  referenceOf,
  referenceTokens,
  type RichToken,
  richTokens,
  sentParts,
  trimUrl,
} from "@/features/chat/richText"

const found = (text: string) =>
  richTokens(text)
    .filter((token) => token.kind !== "text")
    .map((token) => `${token.kind}:${token.text}`)

const joined = (tokens: ReadonlyArray<RichToken>) => tokens.map((token) => token.text).join("")

describe("rich parts of a sent message", () => {
  it("never loses or changes what was typed", () => {
    for (const text of [
      "see https://github.com/pingdotgg/t3code, #71 and `a b` in src/app.ts:37!",
      "a /skill, #fff, #12ab34 and [docs](https://x.dev/a_(b)) (localhost:5173)",
      "```js\nunclosed",
      "",
    ]) {
      expect(joined(richTokens(text))).toBe(text)
      expect(joined(draftTokens(text, new Set(["/skill"])))).toBe(text)
      expect(joined(referenceTokens(text))).toBe(text)
    }
  })

  it("finds addresses, without the punctuation around them", () => {
    expect(found("look at https://github.com/pingdotgg/t3code.")).toEqual([
      "link:https://github.com/pingdotgg/t3code",
    ])
    expect(found("(github.com/pingdotgg/t3code)")).toEqual(["link:github.com/pingdotgg/t3code"])
    expect(found("run localhost:5173/a now")).toEqual(["link:localhost:5173/a"])
    expect(trimUrl("https://a.dev/x_(y)).")).toBe("https://a.dev/x_(y)")
  })

  it("keeps the label of a Markdown link", () => {
    expect(richTokens("[the docs](https://effect.website/docs)")).toEqual([
      {
        kind: "link",
        text: "[the docs](https://effect.website/docs)",
        href: "https://effect.website/docs",
        label: "the docs",
      },
    ])
  })

  it("reads issue numbers without taking every number sign", () => {
    expect(found("fix #71 and acme/app#3")).toEqual(["item:#71", "item:acme/app#3"])
    expect(found("closes #7, #8")).toEqual(["item:#7", "item:#8"])
    expect(found("we are #1 at this")).toEqual([])
    expect(found("C#12 and #0123 and a#b")).toEqual([])
    expect(found("merge !42")).toEqual(["item:!42"])
  })

  it("tells a colour from an issue and a word", () => {
    expect(found("use #5865f2, #1a1a1a and #fff")).toEqual([
      "color:#5865f2",
      "color:#1a1a1a",
      "color:#fff",
    ])
    expect(found("rgb(0 0 0 / 50%) or oklch(0.7 0.1 200)")).toEqual([
      "color:rgb(0 0 0 / 50%)",
      "color:oklch(0.7 0.1 200)",
    ])
    expect(found("#dad and #123")).toEqual(["item:#123"])
  })

  it("offers files, names and skills to be looked up", () => {
    expect(found("ChatBox.tsx:37 on feat/rich-text")).toEqual([
      "file:ChatBox.tsx:37",
      "name:feat/rich-text",
    ])
    expect(found("/humanity:review this")).toEqual(["skill:/humanity:review"])
    expect(found("in /usr/bin and 1/2")).toEqual(["name:1/2"])
  })

  it("leaves inline code whole", () => {
    expect(found("set `#71 https://a.dev`")).toEqual(["code:`#71 https://a.dev`"])
  })

  it("marks links and known skills while typing", () => {
    const marked = draftTokens(
      "/review /other https://a.dev [x](https://b.dev)",
      new Set(["/review"]),
    )
    expect(marked.filter((token) => token.kind !== "text").map((token) => token.text)).toEqual([
      "/review",
      "https://a.dev",
    ])
  })

  it("reads one reference back from its text", () => {
    for (const text of ["#71", "#7", "acme/app#3", "#5865f2", "src/app.ts:4", "/review", "feat/x"])
      expect(referenceOf(text)?.text, text).toBe(text)
    expect(referenceOf("two words")).toBeUndefined()
  })
})

describe("the parts of a sent message", () => {
  it("separates code, a link on its own line and the rest", () => {
    expect(
      sentParts("Look at this\n\nhttps://github.com/a/b\n\n```ts\nhttps://x.dev\n```\ndone"),
    ).toEqual([
      { kind: "prose", text: "Look at this" },
      { kind: "link", href: "https://github.com/a/b", text: "https://github.com/a/b" },
      { kind: "fence", text: "```ts\nhttps://x.dev\n```" },
      { kind: "prose", text: "done" },
    ])
  })

  it("keeps an unclosed fence as it was typed", () => {
    expect(sentParts("```ts\nconst a = 1")).toEqual([{ kind: "prose", text: "```ts\nconst a = 1" }])
  })

  it("keeps indentation and blank lines inside the text", () => {
    expect(sentParts("  a\n\n  b")).toEqual([{ kind: "prose", text: "  a\n\n  b" }])
  })

  it("finds a stack trace between words", () => {
    const trace = [
      "TypeError: x is not a function",
      "    at run (src/app.ts:4:2)",
      "    at node:internal/main:1:1",
    ].join("\n")
    expect(sentParts(`I get this:\n\n${trace}\n\nany idea?`)).toEqual([
      { kind: "prose", text: "I get this:" },
      { kind: "trace", text: trace },
      { kind: "prose", text: "any idea?" },
    ])
  })
})
