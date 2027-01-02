import process from "node:process"
import { existsSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline"

const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)

const notSetUp = process.argv.includes("--not-set-up")
const keyFile = process.env.ADDED_KEY_FILE
const signedOut =
  process.argv.includes("--signed-out") && (keyFile === undefined || !existsSync(keyFile))

if (process.argv.includes("login")) {
  writeFileSync(keyFile, "in")
  process.exit(0)
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  if (method === "initialize") {
    return send({
      id,
      result: {
        protocolVersion: params.protocolVersion,
        agentCapabilities: {},
        agentInfo: { name: "added", version: process.env.ADDED_VERSION ?? "1.0.0" },
        authMethods: [
          { id: "web", name: "Browser", description: "With your account" },
          { id: "never", name: "Never", type: "agent" },
          { id: "shell", name: "Terminal", type: "terminal", args: ["login"], env: { A: "1" } },
          { id: "key", name: "Key", type: "env_var", vars: [{ name: "KEY" }] },
          { name: "Broken" },
        ],
      },
    })
  }
  if (method === "authenticate") {
    if (params.methodId === "never") return
    writeFileSync(keyFile, "in")
    return send({ id, result: {} })
  }
  if (method === "session/new" && notSetUp) {
    return send({ id, error: { code: -32603, message: "No model provider is set." } })
  }
  if (method === "session/new") {
    return signedOut
      ? send({ id, error: { code: -32000, message: "Sign in first." } })
      : send({
          id,
          result: {
            sessionId: "s1",
            configOptions: [
              {
                id: "model",
                category: "model",
                type: "select",
                currentValue: "fast",
                options: [
                  { value: "fast", name: "Fast" },
                  { value: "deep", name: "Deep", description: "Slower" },
                ],
              },
            ],
          },
        })
  }
  send({ id, error: { code: -32601, message: "Unknown" } })
})
