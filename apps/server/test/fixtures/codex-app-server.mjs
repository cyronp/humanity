import process from "node:process"
import { createInterface } from "node:readline"

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const answers = []

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params, ...answer } = JSON.parse(line)
  switch (method) {
    case undefined:
      answers.push({ id, ...answer })
      return
    case "initialize":
      return send({ id, result: { userAgent: "codex/1.2.3" } })
    case "ask":
      send({ id: params.id, method: "item/commandExecution/requestApproval", params })
      return send({ id, result: {} })
    case "withdraw":
      send({ method: "serverRequest/resolved", params: { threadId: "t1", requestId: params.id } })
      return send({ id, result: {} })
    case "answers":
      return send({ id, result: answers })
  }
})
