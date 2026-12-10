import { describe, expect, it } from "vitest"
import {
  DEFAULT_SENSITIVE_PATHS,
  scanDiffForSecrets,
  scanFileForSecrets,
  secretsInLine,
} from "../src/index.ts"

const githubToken = ["gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("")
const awsKey = ["AK", "IA", "Z7Q3XW4KJ2LM8PRT"].join("")
const privateKey = ["-----BEGIN ", "RSA PRIVATE", " KEY-----"].join("")

describe("secretsInLine", () => {
  it("finds well-known token shapes and masks them", () => {
    const [found] = secretsInLine(`const token = "${githubToken}"`)
    expect(found?.kind).toBe("GitHub token")
    expect(found?.excerpt).not.toContain(githubToken)
    expect(found?.excerpt).toContain("ghp_")
    expect(secretsInLine(`aws_access_key_id = ${awsKey}`)[0]?.kind).toBe("AWS access key")
    expect(secretsInLine(privateKey)[0]?.kind).toBe("Private key")
  })

  it("flags a long random value assigned to a secret-looking name", () => {
    expect(secretsInLine(`API_KEY: "Zx8Qp2Lm9Rt4Vb7Nc1Kd5Wy3"`)[0]?.kind).toBe("Possible secret")
  })

  it("leaves placeholders and ordinary code alone", () => {
    expect(secretsInLine(`API_KEY: "your-api-key-goes-here"`)).toHaveLength(0)
    expect(secretsInLine(`password = "\${process.env.PASSWORD}"`)).toHaveLength(0)
    expect(secretsInLine(`const tokenizer = createTokenizer()`)).toHaveLength(0)
    expect(secretsInLine(`secret: "aaaaaaaaaaaaaaaaaaaa"`)).toHaveLength(0)
  })
})

describe("scanDiffForSecrets", () => {
  const diff = [
    "diff --git a/src/config.ts b/src/config.ts",
    "--- a/src/config.ts",
    "+++ b/src/config.ts",
    "@@ -10,0 +11,2 @@",
    "+export const region = 'eu'",
    `+export const token = "${githubToken}"`,
    "@@ -40 +42 @@",
    `-const old = "${awsKey}"`,
    "+const replaced = true",
    "diff --git a/.env b/.env",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/.env",
    "@@ -0,0 +1 @@",
    "+DEBUG=1",
  ].join("\n")

  it("reports added secrets with their file and line, and sensitive files", () => {
    expect(scanDiffForSecrets(diff, DEFAULT_SENSITIVE_PATHS)).toEqual([
      expect.objectContaining({ file: "src/config.ts", line: 12, kind: "GitHub token" }),
      { file: ".env", line: null, kind: "Sensitive file", excerpt: "" },
    ])
  })

  it("ignores removed lines", () => {
    expect(scanDiffForSecrets(diff).map((finding) => finding.kind)).toEqual(["GitHub token"])
  })
})

describe("scanFileForSecrets", () => {
  it("scans a new file line by line", () => {
    expect(
      scanFileForSecrets("keys/id_rsa", `${privateKey}\nabc\n`, DEFAULT_SENSITIVE_PATHS),
    ).toEqual([
      { file: "keys/id_rsa", line: null, kind: "Sensitive file", excerpt: "" },
      expect.objectContaining({ file: "keys/id_rsa", line: 1, kind: "Private key" }),
    ])
  })
})
