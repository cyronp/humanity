import { describe, expect, it } from "vitest"
import { isIsolatedPartition, isolatedPartition, PREVIEW_PARTITION } from "../src/index.ts"

describe("isolated partitions", () => {
  it("are apart for each run, and never kept on disk", () => {
    const one = isolatedPartition("s-1")
    expect(one).not.toBe(isolatedPartition("s-2"))
    expect(one.startsWith("persist:")).toBe(false)
    expect(isIsolatedPartition(one)).toBe(true)
  })

  it("are not the browser's own, or one a page makes up", () => {
    for (const name of [PREVIEW_PARTITION, "", "persist:other", "persist:humanity-preview-x"]) {
      expect(isIsolatedPartition(name)).toBe(false)
    }
  })
})
