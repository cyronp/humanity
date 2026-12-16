import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { indexFiles, resolveFile } from "@/features/chat/chatLinks"
import { fileListAtom } from "@/features/files/atoms"
import { requestOpenFile } from "@/features/files/openRequest"
import { pathInFolder } from "./fileLinks.ts"
import type { TerminalFileOpener } from "./TerminalView.tsx"

export const useTerminalFiles = (session: Session): TerminalFileOpener | undefined => {
  const listing = useAtomValue(fileListAtom(session.id))
  const files = AsyncResult.isSuccess(listing) ? listing.value.files : undefined
  const folder = session.worktreePath
  const sessionId = session.id
  return useMemo(() => {
    if (files === undefined) return undefined
    const index = indexFiles(files)
    return {
      resolve: (path, cwd) => resolveFile(pathInFolder(path, cwd, folder), index, folder),
      open: (path, line, column) => requestOpenFile(sessionId, path, line, column),
    }
  }, [files, folder, sessionId])
}
