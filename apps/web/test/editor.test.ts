import { describe, expect, it } from "vitest"
import { EXTERNAL_EDITOR_TEMPLATES } from "@humanity/contracts"
import { editorUrl, externalEditorOf, vscodeUrl } from "@/lib/editor"

describe("vscodeUrl", () => {
  it("opens a file under a Windows folder, at a line", () => {
    expect(vscodeUrl("C:\\Users\\me\\repo\\", "src/app.ts", 12)).toBe(
      "vscode://file/C:/Users/me/repo/src/app.ts:12",
    )
  })

  it("opens a file under a POSIX folder, without a line", () => {
    expect(vscodeUrl("/home/me/repo", "src/app.ts")).toBe("vscode://file/home/me/repo/src/app.ts")
  })

  it("escapes characters a URL would misread", () => {
    expect(vscodeUrl("/home/me/my repo", "docs/a#b?.md", 1)).toBe(
      "vscode://file/home/me/my%20repo/docs/a%23b%3F.md:1",
    )
  })
})

describe("editorUrl", () => {
  it("fills each editor's template", () => {
    expect(editorUrl(EXTERNAL_EDITOR_TEMPLATES.cursor, "/r", "a.ts", 3, 7)).toBe(
      "cursor://file/r/a.ts:3:7",
    )
    expect(editorUrl(EXTERNAL_EDITOR_TEMPLATES.zed, "/r", "a.ts")).toBe("zed://file/r/a.ts")
    expect(editorUrl("myeditor://open?file={path}&line={line}", "/r", "a.ts", 9)).toBe(
      "myeditor://open?file=/r/a.ts&line=9",
    )
  })

  it("refuses a custom template that is not a safe URL", () => {
    expect(
      externalEditorOf({ externalEditor: "custom", externalEditorUrl: "javascript:{path}" })
        .template,
    ).toBeUndefined()
    expect(
      externalEditorOf({ externalEditor: "custom", externalEditorUrl: "subl://open?url={path}" })
        .template,
    ).toBe("subl://open?url={path}")
    expect(externalEditorOf({ externalEditor: "zed", externalEditorUrl: null }).name).toBe("Zed")
  })
})
