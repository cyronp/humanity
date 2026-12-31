import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { defaultRemarkPlugins, Streamdown } from "streamdown"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  FILE_LINK,
  fileLinkTarget,
  indexFiles,
  parseLocalImage,
  parseScreenshotPath,
  remarkFileLinks,
  remoteImageAddress,
  resolveWorkspacePath,
  turnMediaOf,
} from "@/features/chat/chatLinks"
import { MarkdownImage, MarkdownLink } from "@/features/chat/RichLinks"
import type { SessionId, ToolCall } from "@humanity/contracts"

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

  it("rewrites local and file: image paths so Streamdown does not block them", () => {
    const seen: Array<string> = []
    renderToStaticMarkup(
      createElement(
        Streamdown,
        {
          mode: "static",
          remarkPlugins: [...Object.values(defaultRemarkPlugins), remarkFileLinks],
          components: {
            img: (props) => {
              seen.push(typeof props.src === "string" ? props.src : "")
              return null
            },
          },
        },
        [
          "![shot](C:\\Users\\dev\\.humanity\\screenshots\\s-1\\2026-12-14T10-04-12-000Z-7c1e2a90.png)",
          "![local](docs/empty.png)",
          "![file](file:///C:/work/repo/docs/empty.png)",
          "![remote](https://attacker.example/x.png)",
        ].join("\n\n"),
      ),
    )
    expect(seen[0]?.startsWith(FILE_LINK)).toBe(true)
    expect(parseScreenshotPath(fileLinkTarget(seen[0] ?? "") ?? "", "s-1")).toBe(
      "2026-12-14T10-04-12-000Z-7c1e2a90.png",
    )
    expect(fileLinkTarget(seen[1] ?? "")).toBe("docs/empty.png")
    expect(fileLinkTarget(seen[2] ?? "")).toBe("C:/work/repo/docs/empty.png")
    expect(seen[3]).toBe("https://attacker.example/x.png")
  })
})

describe("local image and screenshot parsing", () => {
  const SHOT = "2026-12-14T10-04-12-000Z-7c1e2a90.png"
  const FOLDER = "C:\\work\\repo"
  const FILES = indexFiles(["docs/empty.png", "src/app.ts"])

  it("recognizes screenshots belonging to the current session only", () => {
    expect(parseScreenshotPath(`C:\\Users\\dev\\.humanity\\screenshots\\s-1\\${SHOT}`, "s-1")).toBe(
      SHOT,
    )
    expect(parseScreenshotPath(`/home/dev/.humanity/screenshots/s-1/${SHOT}`, "s-1")).toBe(SHOT)
    expect(parseScreenshotPath(SHOT, "s-1")).toBe(SHOT)
    expect(
      parseScreenshotPath(`C:\\Users\\dev\\.humanity\\screenshots\\s-other\\${SHOT}`, "s-1"),
    ).toBeUndefined()
    expect(parseScreenshotPath("docs/empty.png", "s-1")).toBeUndefined()
  })

  it("resolves workspace images inside the folder, including unlisted ones, and refuses outside paths", () => {
    expect(parseLocalImage("docs/empty.png", "s-1", FOLDER, FILES)).toEqual({
      _tag: "workspace",
      path: "docs/empty.png",
      displayPath: "docs/empty.png",
    })
    expect(parseLocalImage("empty.png", "s-1", FOLDER, FILES)).toEqual({
      _tag: "workspace",
      path: "docs/empty.png",
      displayPath: "docs/empty.png",
    })
    expect(
      parseLocalImage("docs/screenshots/ui-review/card/after.png", "s-1", FOLDER, FILES),
    ).toEqual({
      _tag: "workspace",
      path: "docs/screenshots/ui-review/card/after.png",
      displayPath: "docs/screenshots/ui-review/card/after.png",
    })
    expect(parseLocalImage("C:\\work\\repo\\docs\\diagram.svg", "s-1", FOLDER, FILES)).toEqual({
      _tag: "workspace",
      path: "docs/diagram.svg",
      displayPath: "docs/diagram.svg",
    })
    expect(
      parseLocalImage(
        "C:\\Users\\dev.humanity\\worktrees\\p-acme\\s-1\\docs\\diagram.svg",
        "s-1",
        "C:\\Users\\dev\\.humanity\\worktrees\\p-acme\\s-1",
        FILES,
      ),
    ).toEqual({
      _tag: "workspace",
      path: "docs/diagram.svg",
      displayPath: "docs/diagram.svg",
    })
    expect(parseLocalImage("C:\\elsewhere\\secret.png", "s-1", FOLDER, FILES)).toBeUndefined()
    expect(parseLocalImage("../outside.png", "s-1", FOLDER, FILES)).toBeUndefined()
    expect(parseLocalImage("src/app.ts", "s-1", FOLDER, FILES)).toBeUndefined()
  })

  it("resolves explicit workspace links while rejecting escapes", () => {
    expect(resolveWorkspacePath("docs/screenshots/after.png", FOLDER, FILES)).toBe(
      "docs/screenshots/after.png",
    )
    expect(resolveWorkspacePath("C:\\work\\repo\\new.ts", FOLDER, FILES)).toBe("new.ts")
    expect(resolveWorkspacePath("C:\\elsewhere\\new.ts", FOLDER, FILES)).toBeUndefined()
    expect(resolveWorkspacePath(".git/config", FOLDER, FILES)).toBeUndefined()
  })

  it("collects turn screenshots and read images while omitting ones already embedded in the reply", () => {
    const SHOT_2 = "2026-12-14T10-05-00-000Z-11223344.png"
    const call = (
      toolUseId: string,
      toolName: string,
      content: string,
      isError = false,
    ): ToolCall => ({
      id: toolUseId,
      toolUseId,
      sessionId: "s-1" as SessionId,
      toolName,
      input: {},
      output: { toolUseId, content, isError },
      status: isError ? "failed" : "succeeded",
      startedAt: "2026-12-14T10:04:00.000Z",
      finishedAt: "2026-12-14T10:04:01.000Z",
    })
    const steps = [
      {
        _tag: "tool" as const,
        toolUseId: "t1",
        toolName: "mcp__humanity__preview_screenshot",
        input: { selector: ".err" },
      },
      {
        _tag: "tool" as const,
        toolUseId: "t2",
        toolName: "mcp__humanity__preview_screenshot",
        input: {},
      },
      {
        _tag: "tool" as const,
        toolUseId: "t3",
        toolName: "Read",
        input: { file_path: "docs/empty.png" },
      },
      {
        _tag: "tool" as const,
        toolUseId: "t4",
        toolName: "Read",
        input: { file_path: "src/app.ts" },
      },
      {
        _tag: "tool" as const,
        toolUseId: "t5",
        toolName: "mcp__humanity__preview_screenshot",
        input: {},
      },
    ]
    const toolCalls: Record<string, ToolCall> = {
      t1: call(
        "t1",
        "mcp__humanity__preview_screenshot",
        `Captured .err, 1280×800.\nScreenshot saved as ${SHOT} (C:\\Users\\dev\\.humanity\\screenshots\\s-1\\${SHOT}).`,
      ),
      t2: call(
        "t2",
        "mcp__humanity__preview_screenshot",
        `Captured visible page, 1280×800.\nScreenshot saved as ${SHOT_2} (C:\\Users\\dev\\.humanity\\screenshots\\s-1\\${SHOT_2}).`,
      ),
      t3: call("t3", "Read", "Read image"),
      t4: call("t4", "Read", "export const x = 1"),
      t5: call("t5", "mcp__humanity__preview_screenshot", "Failed", true),
    }
    const reply = [
      {
        _tag: "text" as const,
        text: `Here is the final page:\n\n![After](C:\\Users\\dev\\.humanity\\screenshots\\s-1\\${SHOT_2})`,
      },
    ]

    const media = turnMediaOf(steps, toolCalls, reply, "s-1", FOLDER, FILES)
    expect(media).toEqual([
      {
        key: `shot:${SHOT}`,
        source: { _tag: "screenshot", name: SHOT, displayPath: SHOT },
        label: "Screenshot · .err",
        detail: "1280×800",
      },
      {
        key: "file:docs/empty.png",
        source: { _tag: "workspace", path: "docs/empty.png", displayPath: "docs/empty.png" },
        label: "empty.png",
        detail: "docs/empty.png",
      },
    ])

    const presented = turnMediaOf(
      steps,
      toolCalls,
      [
        {
          _tag: "text",
          text: `\`\`\`\n${SHOT}\n\`\`\`\nSee \`docs/empty.png\`, then [the page](${SHOT_2}) and [\`Empty\`](docs/empty.png).`,
        },
      ],
      "s-1",
      FOLDER,
      FILES,
    )
    expect(presented.map(({ key, label }) => [key, label])).toEqual([
      ["file:docs/empty.png", "Empty"],
      [`shot:${SHOT_2}`, "the page"],
      [`shot:${SHOT}`, "Screenshot · .err"],
    ])
  })
})
