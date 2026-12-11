import { describe, expect, it } from "vitest"
import { keptCommandLine, maskCommandSecrets } from "../src/index.ts"

const token = ["ghp", "_", "a".repeat(18), "B".repeat(18)].join("")

describe("command history", () => {
  it("leaves out commands that start with a space, as shells do", () => {
    expect(keptCommandLine(" rm -rf build")).toBeUndefined()
    expect(keptCommandLine("")).toBeUndefined()
    expect(keptCommandLine("npm test  ")).toBe("npm test")
  })

  it("masks secrets in a command line", () => {
    expect(maskCommandSecrets("export API_KEY=abc123")).toBe("export API_KEY=••••••••")
    expect(maskCommandSecrets('$env:GH_TOKEN="xyz"')).toBe("$env:GH_TOKEN=••••••••")
    expect(maskCommandSecrets("mysql --password=hunter22 db")).toBe("mysql --password=•••••••• db")
    expect(maskCommandSecrets("curl -u me:hunter22 https://x.test")).toBe(
      "curl -u me:•••••••• https://x.test",
    )
    expect(maskCommandSecrets(`git clone https://${token}@github.com/o/r`)).not.toContain(token)
    expect(maskCommandSecrets("export TOKEN=$OTHER_TOKEN")).toBe("export TOKEN=$OTHER_TOKEN")
    expect(maskCommandSecrets("npm run build")).toBe("npm run build")
  })
})
