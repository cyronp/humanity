import process from "node:process"
import { createInterface } from "node:readline"

const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)

const notSetUp = process.argv.includes("--not-set-up")
const signedOut = process.argv.includes("--signed-out")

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
      },
    })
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
