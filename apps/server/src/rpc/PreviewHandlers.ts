import { isScreenshotName, PreviewFileRefused, PreviewRpcs } from "@humanity/contracts"
import { Effect, FileSystem } from "effect"
import { join } from "node:path"
import { isInsideDir } from "../paths.ts"
import { PreviewBridge } from "../preview/PreviewBridge.ts"
import { PreviewFiles } from "../preview/PreviewFiles.ts"
import { PreviewService } from "../preview/PreviewService.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { SessionService } from "../services/SessionService.ts"

export const PreviewHandlers = PreviewRpcs.toLayer(
  Effect.gen(function* () {
    const preview = yield* PreviewService
    const files = yield* PreviewFiles
    const bridge = yield* PreviewBridge
    const sessions = yield* SessionService
    const config = yield* ServerConfig
    const fs = yield* FileSystem.FileSystem
    return PreviewRpcs.of({
      "Preview.servers": ({ fast }) => preview.servers(fast),
      "Preview.stopServer": ({ pid, port }) => preview.stopServer(pid, port),
      "Preview.probe": ({ url, embedder }) => preview.probe(url, embedder),
      "Preview.fileUrl": ({ sessionId, path }) => files.urlFor(sessionId, path),
      "Preview.pageUrl": ({ html }) => files.urlForPage(html),
      "Preview.agentRequests": ({ sessionId }) => bridge.requests(sessionId),
      "Preview.agentReply": ({ requestId, outcome }) => bridge.reply(requestId, outcome),
      "Preview.screenshot": ({ sessionId, name }) =>
        Effect.gen(function* () {
          yield* sessions.get(sessionId)
          const refused = (reason: string) => new PreviewFileRefused({ path: name, reason })
          if (!isScreenshotName(name)) return yield* refused("not a screenshot of this thread")
          const dir = join(config.screenshotsDir, sessionId)
          const path = join(dir, name)
          if (!isInsideDir(config.screenshotsDir, path)) {
            return yield* refused("not a screenshot of this thread")
          }
          const bytes = yield* fs
            .readFile(path)
            .pipe(Effect.mapError(() => refused("it was deleted, with the newest twenty kept")))
          return Buffer.from(bytes).toString("base64")
        }),
    })
  }),
)
