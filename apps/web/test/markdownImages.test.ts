import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Streamdown } from "streamdown"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { remoteImageAddress } from "@/features/chat/chatLinks"
import { MarkdownImage, MarkdownLink } from "@/features/chat/RichLinks"

const PAGE = "http://127.0.0.1:4317"

describe("remoteImageAddress", () => {
  it("names an image another server would be asked for", () => {
    expect(remoteImageAddress("https://attacker.example/x.png?d=secret", PAGE)).toBe(
      "https://attacker.example/x.png?d=secret",
    )
    expect(remoteImageAddress("//attacker.example/x.png", PAGE)).toBe(
      "http://attacker.example/x.png",
    )
    expect(remoteImageAddress("http://127.0.0.1:9999/x.png", PAGE)).toBe(
      "http://127.0.0.1:9999/x.png",
    )
  })

  it("leaves images that come with the page alone", () => {
    for (const src of ["data:image/png;base64,AAAA", "/icon.png", "docs/a.png", `${PAGE}/a.png`]) {
      expect(remoteImageAddress(src, PAGE), src).toBeUndefined()
    }
  })
})

describe("an image in markdown", () => {
  beforeEach(() => void vi.stubGlobal("location", { origin: PAGE }))
  afterEach(() => void vi.unstubAllGlobals())

  const render = (text: string) =>
    renderToStaticMarkup(
      createElement(
        Streamdown,
        { mode: "static", components: { a: MarkdownLink, img: MarkdownImage } },
        text,
      ),
    )

  it("shows a remote one as a link instead of loading it", () => {
    const html = render("Look: ![a chart](https://attacker.example/x.png?d=secret)")
    expect(html).not.toContain("<img")
    expect(html).toContain("a chart")
  })

  it("keeps a linked badge as the text of its own link", () => {
    const html = render("[![build](https://img.example/b.svg)](https://ci.example/run)")
    expect(html).not.toContain("<img")
    expect(html).not.toContain("img.example")
    expect(html).toContain("build")
  })
})
