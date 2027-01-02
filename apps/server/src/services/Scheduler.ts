import { nextRunAfter, type ScheduledTask } from "@humanity/contracts"
import { Context, DateTime, Effect, Layer, Stream } from "effect"
import { ScheduleRepo } from "../db/ScheduleRepo.ts"
import { SessionEvents } from "./SessionEvents.ts"
import { SessionService } from "./SessionService.ts"

const LOOK_EVERY = "20 seconds"

export class Scheduler extends Context.Service<Scheduler, { readonly look: Effect.Effect<void> }>()(
  "humanity/Scheduler",
) {
  static readonly layer = Layer.effect(
    Scheduler,
    Effect.gen(function* () {
      const schedules = yield* ScheduleRepo
      const sessions = yield* SessionService
      const events = yield* SessionEvents

      const run = (task: ScheduledTask, now: string) =>
        Effect.gen(function* () {
          const nextRunAt =
            task.repeat === null || task.nextRunAt === null
              ? null
              : nextRunAfter(task.nextRunAt, task.repeat, new Date(now))
          yield* schedules.update(task.id, { nextRunAt, lastRunAt: now, problem: null })
          const runBound =
            task.bindToSessionId == null
              ? undefined
              : sessions.sendMessage(task.bindToSessionId, task.prompt).pipe(
                  Effect.as({ id: task.bindToSessionId }),
                )
          const runNew = sessions.create({
            projectId: task.projectId,
            title: task.title,
            prompt: task.prompt,
            provider: task.provider,
            model: task.model ?? undefined,
            effort: task.effort ?? undefined,
            worktree: task.worktree,
            presetId: task.presetId ?? undefined,
            opener: { autonomy: task.autonomy, afterPlan: null },
          })
          yield* (runBound === undefined ? runNew : runBound.pipe(Effect.catch(() => runNew))).pipe(
            Effect.flatMap((session) =>
              nextRunAt === null
                ? schedules.remove(task.id)
                : schedules.update(task.id, {
                    nextRunAt,
                    lastRunAt: now,
                    lastSessionId: session.id,
                  }),
            ),
            Effect.catch((error) =>
              schedules.update(task.id, {
                nextRunAt,
                lastRunAt: now,
                problem: error.message || error._tag,
              }),
            ),
          )
          yield* events.publishApp({ _tag: "Changed", part: "schedules" })
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("could not start a scheduled thread", { id: task.id, cause }),
          ),
        )

      const look = Effect.gen(function* () {
        const now = DateTime.formatIso(yield* DateTime.now)
        yield* Effect.forEach(yield* schedules.due(now), (task) => run(task, now), {
          discard: true,
        })
      })

      yield* Effect.forkScoped(Stream.tick(LOOK_EVERY).pipe(Stream.runForEach(() => look)))

      return Scheduler.of({ look })
    }),
  )
}
