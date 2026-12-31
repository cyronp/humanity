import { describe, expect, it } from "vitest"
import { siteLink } from "@/features/chat/sites"

const label = (href: string) => siteLink(href)?.label

describe("a link to a known site", () => {
  it("is named after what it opens", () => {
    expect(label("https://www.npmjs.com/package/@effect/platform")).toBe("@effect/platform")
    expect(label("https://linear.app/acme/issue/ENG-42/fix-it")).toBe("ENG-42")
    expect(label("https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter")).toBe(
      "backdrop filter",
    )
    expect(label("https://www.figma.com/design/abc/Chat-Box?node-id=1")).toBe("Chat Box")
  })

  it("only takes the icon of the site itself", () => {
    expect(siteLink("https://docs.npmjs.com/x")?.name).toBe("npm")
    expect(siteLink("https://npmjs.com.evil.dev/package/react")?.icon).toBeUndefined()
    expect(label("https://evil.dev/a/b")).toBe("evil.dev/a/b")
    expect(siteLink("javascript:alert(1)")).toBeUndefined()
  })
})
