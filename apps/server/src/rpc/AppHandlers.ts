import { AppRpcs } from "@humanity/contracts"
import { Effect, Stream } from "effect"
import { ScheduleRepo } from "../db/ScheduleRepo.ts"
import { SessionEvents } from "../services/SessionEvents.ts"

export const AppHandlers = AppRpcs.toLayer(
  Effect.gen(function* () {
    const events = yield* SessionEvents
    const schedules = yield* ScheduleRepo
    return AppRpcs.of({
      "App.events": () =>
        Stream.unwrap(Effect.map(events.subscribeApp, (app) => Stream.fromSubscription(app))),
      "App.schedules": () => schedules.list,
      "App.removeSchedule": ({ id }) =>
        Effect.andThen(
          schedules.remove(id),
          Effect.asVoid(events.publishApp({ _tag: "Changed", part: "schedules" })),
        ),
    })
  }),
)
