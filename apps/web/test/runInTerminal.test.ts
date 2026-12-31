import { describe, expect, it } from "vitest"
import type { TerminalInfo } from "@humanity/contracts"
import { pickRunTarget, runnableCommand } from "../src/features/terminal/runInTerminal.ts"
import { languageName, oneCommand } from "../src/features/chat/codeLanguage.ts"
import { codeBlockOf } from "../src/features/chat/MarkdownPre.tsx"

const terminal = (id: string, busy: boolean | null) => ({ id, busy }) as unknown as TerminalInfo

describe("run in terminal", () => {
  it("drops prompts and keeps each line", () => {
    expect(runnableCommand("$ npm install\r\n$ npm test\n")).toBe("npm install\nnpm test")
    expect(runnableCommand("PS C:\\repo> npm run build")).toBe("npm run build")
    expect(runnableCommand("   ")).toBe("")
  })

  it("prefers the active terminal while it is idle, else another idle one", () => {
    const list = [terminal("a", false), terminal("b", true), terminal("c", null)]
    expect(pickRunTarget(list, "c")?.id).toBe("c")
    expect(pickRunTarget(list, "b")?.id).toBe("a")
    expect(pickRunTarget([terminal("b", true)], "b")).toBeUndefined()
  })

  it("reads the language and the code of a block", () => {
    const block = (language: string) => ({
      type: "element",
      tagName: "pre",
      children: [
        {
          type: "element",
          tagName: "code",
          properties: { className: [`language-${language}`] },
          children: [{ type: "text", value: "npm test\n" }],
        },
      ],
    })
    expect(codeBlockOf(block("bash"))).toEqual({ language: "bash", code: "npm test" })
    expect(codeBlockOf(undefined)).toBeUndefined()
  })

  it("shows a single command as one row", () => {
    expect(oneCommand("$ npm test\n")).toBe("npm test")
    expect(oneCommand("npm ci\nnpm test")).toBeUndefined()
    expect(oneCommand("# only a note")).toBeUndefined()
    expect(oneCommand("")).toBeUndefined()
  })

  it("names the language and picks its icon", () => {
    expect(languageName("ts")).toEqual({ label: "TypeScript", file: "file.ts" })
    expect(languageName("Dockerfile")).toEqual({ label: "Dockerfile", file: "Dockerfile" })
    expect(languageName("elixir")).toEqual({ label: "elixir", file: "file.elixir" })
    expect(languageName("text")).toBeUndefined()
  })
})
