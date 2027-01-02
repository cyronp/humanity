import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LINGER_MS, makeKeepAwake } from "../src/awake.ts"

const makeBlocker = () => {
  const held = new Set<number>()
  let next = 0
  return {
    held,
    start: () => {
      held.add(next)
      return next++
    },
    stop: (id: number) => void held.delete(id),
  }
}

describe("keeping the computer awake", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("holds while agents work and lets go a little after the last one", () => {
    const blocker = makeBlocker()
    const awake = makeKeepAwake(blocker, true)
    awake.setWorking(true)
    awake.setWorking(true)
    expect(blocker.held.size).toBe(1)
    awake.setWorking(false)
    vi.advanceTimersByTime(LINGER_MS - 1)
    expect(blocker.held.size).toBe(1)
    vi.advanceTimersByTime(1)
    expect(blocker.held.size).toBe(0)
  })

  it("keeps holding between two turns", () => {
    const blocker = makeBlocker()
    const awake = makeKeepAwake(blocker, true)
    awake.setWorking(true)
    awake.setWorking(false)
    vi.advanceTimersByTime(LINGER_MS / 2)
    awake.setWorking(true)
    vi.advanceTimersByTime(LINGER_MS * 2)
    expect(blocker.held.size).toBe(1)
  })

  it("lets go at once when turned off, and holds again when turned on", () => {
    const blocker = makeBlocker()
    const awake = makeKeepAwake(blocker, false)
    awake.setWorking(true)
    expect(blocker.held.size).toBe(0)
    awake.setEnabled(true)
    expect(blocker.held.size).toBe(1)
    awake.setEnabled(false)
    expect(blocker.held.size).toBe(0)
  })
})
