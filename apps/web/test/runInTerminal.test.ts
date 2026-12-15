import { describe, expect, it } from "vitest"
import type { TerminalInfo } from "@humanity/contracts"
import { pickRunTarget, runnableCommand } from "../src/features/terminal/runInTerminal.ts"
import { shellBlockOf } from "../src/features/chat/RunnableCode.tsx"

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

  it("offers shell blocks only", () => {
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
    expect(shellBlockOf(block("bash"))).toEqual({ language: "bash", code: "npm test\n" })
    expect(shellBlockOf(block("PowerShell"))?.language).toBe("PowerShell")
    expect(shellBlockOf(block("ts"))).toBeUndefined()
    expect(shellBlockOf(undefined)).toBeUndefined()
  })
})
