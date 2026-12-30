import { DatabaseSync } from "node:sqlite"
import { parentPort, workerData } from "node:worker_threads"

// Only the compiled, parameterized search query is sent to this worker.
const db = new DatabaseSync(workerData, { readOnly: true })
db.exec("PRAGMA busy_timeout=2000")
parentPort.on("message", ([sql, parameters]) => {
  try {
    parentPort.postMessage(db.prepare(sql).all(...parameters))
  } catch {
    parentPort.postMessage([])
  }
})
