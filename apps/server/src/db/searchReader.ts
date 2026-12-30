import { Worker } from "node:worker_threads"
import { Effect, Semaphore } from "effect"
import type { SqlClient, Statement } from "effect/sql"

// Keep one lazy, read-only connection. A broad FTS query must not block other daemon RPCs.
// Each search box has its own queue key so concurrent windows never cancel one another.
export const makeSearchReader = (sql: SqlClient.SqlClient) =>
  Effect.gen(function* () {
    const databases = yield* sql<{ name: string; file: string }>`PRAGMA database_list`.pipe(
      Effect.orDie,
    )
    const filename = databases.find((db) => db.name === "main")?.file
    const lock = yield* Semaphore.make(1)
    const latest = new Map<string, symbol>()
    let worker: Worker | undefined
    let complete: ((rows: ReadonlyArray<unknown> | undefined) => void) | undefined
    let disabled = false

    const start = () => {
      const reader = new Worker(new URL("./searchWorker.mjs", import.meta.url), {
        workerData: filename,
        execArgv: [],
      })
      reader.on("message", (rows: ReadonlyArray<unknown>) => {
        complete?.(rows)
        complete = undefined
      })
      reader.on("error", () => {
        disabled = true
      })
      reader.on("exit", () => {
        worker = undefined
        complete?.(undefined)
        complete = undefined
      })
      return reader
    }
    yield* Effect.addFinalizer(() =>
      Effect.promise(async () => {
        await worker?.terminate()
      }),
    )

    return (statement: Statement.Statement<unknown>, key?: string) =>
      Effect.suspend(() => {
        if (!filename || disabled) return statement
        const ticket = Symbol()
        if (key) latest.set(key, ticket)
        return lock
          .withPermits(1)(
            Effect.gen(function* () {
              if (key && latest.get(key) !== ticket) return []
              if (disabled) return yield* statement
              const rows = yield* Effect.tryPromise(
                () =>
                  new Promise<ReadonlyArray<unknown> | undefined>((resolve) => {
                    worker ??= start()
                    complete = resolve
                    worker.postMessage(statement.compile())
                  }),
              ).pipe(
                Effect.orElseSucceed(() => undefined),
                Effect.uninterruptible,
              )
              // In-memory test stores and runtimes without worker support use the existing connection.
              return rows ?? (yield* statement)
            }),
          )
          .pipe(
            Effect.ensuring(
              Effect.sync(() => {
                if (key && latest.get(key) === ticket) latest.delete(key)
              }),
            ),
          )
      })
  })
