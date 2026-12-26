import { describe, expect, it } from "vitest"
import { hasFailed, pageOf } from "../src/features/terminal/status.ts"

const idle = { state: "running", busy: false, exitCode: null, lastExitCode: null } as const

describe("what a terminal's last row says", () => {
  it("fails on a bad exit code, not while running or after Ctrl+C", () => {
    expect(hasFailed(idle)).toBe(false)
    expect(hasFailed({ ...idle, lastExitCode: 0 })).toBe(false)
    expect(hasFailed({ ...idle, lastExitCode: 1 })).toBe(true)
    expect(hasFailed({ ...idle, lastExitCode: 1, busy: true })).toBe(false)
    expect(hasFailed({ ...idle, lastExitCode: 130 })).toBe(false)
    expect(hasFailed({ ...idle, lastExitCode: 1, state: "exited", exitCode: 0 })).toBe(false)
  })

  it("offers only a page the running command printed", () => {
    const urls = [
      { url: "http://localhost:3000/", seenAt: "2026-01-01T10:00:00.000Z" },
      { url: "http://localhost:5173/", seenAt: "2026-01-01T12:00:00.000Z" },
    ]
    expect(pageOf({ busy: true, busySince: "2026-01-01T11:00:00.000Z", urls })).toBe(
      "http://localhost:5173/",
    )
    expect(pageOf({ busy: true, busySince: "2026-01-01T13:00:00.000Z", urls })).toBeUndefined()
    expect(pageOf({ busy: false, busySince: null, urls })).toBeUndefined()
  })
})
