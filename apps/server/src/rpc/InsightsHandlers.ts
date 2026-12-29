import {
  ActivityRpcs,
  ArenaReviewRpcs,
  BriefingRpcs,
  forecastUsage,
  HandoffRpcs,
  ImportsRpcs,
  LibraryRpcs,
} from "@humanity/contracts"
import { DateTime, Effect } from "effect"
import { UsageRepo } from "../db/UsageRepo.ts"
import { ArenaReviewService } from "../services/ArenaReviewService.ts"
import { BriefingService } from "../services/BriefingService.ts"
import { ImportService } from "../services/ImportService.ts"
import { LibraryService } from "../services/LibraryService.ts"
import { LimitHandoffService } from "../services/LimitHandoffService.ts"
import { ThreadTelemetry } from "../services/ThreadTelemetry.ts"

const FORECAST_DAYS = 8

export const LibraryHandlers = LibraryRpcs.toLayer(
  Effect.gen(function* () {
    const library = yield* LibraryService
    return LibraryRpcs.of({
      "Library.bookmarks": () => library.bookmarks,
      "Library.saveBookmark": ({ bookmark }) => library.saveBookmark(bookmark),
      "Library.removeBookmark": ({ id }) => library.removeBookmark(id),
      "Library.templates": () => library.templates,
      "Library.saveTemplate": ({ template }) => library.saveTemplate(template),
      "Library.removeTemplate": ({ id }) => library.removeTemplate(id),
    })
  }),
)

export const BriefingHandlers = BriefingRpcs.toLayer(
  Effect.gen(function* () {
    const briefing = yield* BriefingService
    return BriefingRpcs.of({
      "Briefing.get": () => briefing.get,
      "Briefing.acknowledge": ({ at }) => briefing.acknowledge(at),
    })
  }),
)

export const ActivityHandlers = ActivityRpcs.toLayer(
  Effect.gen(function* () {
    const telemetry = yield* ThreadTelemetry
    const usage = yield* UsageRepo
    return ActivityRpcs.of({
      "Activity.map": ({ projectId }) => telemetry.activityMap(projectId),
      "Activity.forecasts": () =>
        Effect.gen(function* () {
          const now = yield* DateTime.now
          const since = DateTime.formatIso(DateTime.subtract(now, { days: FORECAST_DAYS }))
          return forecastUsage(yield* usage.planSamples(since), DateTime.toDateUtc(now))
        }),
    })
  }),
)

export const ImportsHandlers = ImportsRpcs.toLayer(
  Effect.gen(function* () {
    const imports = yield* ImportService
    return ImportsRpcs.of({
      "Imports.list": ({ projectId }) => imports.list(projectId),
      "Imports.preview": ({ projectId, candidateId }) => imports.preview(projectId, candidateId),
      "Imports.run": ({ projectId, candidateId }) => imports.run(projectId, candidateId),
    })
  }),
)

export const LimitHandoffHandlers = HandoffRpcs.toLayer(
  Effect.gen(function* () {
    const handoff = yield* LimitHandoffService
    return HandoffRpcs.of({
      "LimitHandoff.prepare": (options) => handoff.prepare(options),
      "LimitHandoff.confirm": (options) => handoff.confirm(options),
    })
  }),
)

export const ArenaReviewHandlers = ArenaReviewRpcs.toLayer(
  Effect.gen(function* () {
    const reviews = yield* ArenaReviewService
    return ArenaReviewRpcs.of({
      "ArenaReview.preview": (options) => reviews.preview(options),
      "ArenaReview.request": (options) => reviews.request(options),
      "ArenaReview.list": ({ groupId }) => reviews.list(groupId),
    })
  }),
)
