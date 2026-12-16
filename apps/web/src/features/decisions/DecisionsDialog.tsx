import { ScrollText } from "lucide-react"
import { lazy, Suspense } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { closeDecisions, useDecisionsScope } from "./decisions.ts"

const DecisionsPage = lazy(() => import("./DecisionsPage.tsx"))

export function DecisionsDialog() {
  const scope = useDecisionsScope()
  return (
    <Dialog open={scope !== undefined} onOpenChange={(next) => !next && closeDecisions()}>
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-5xl"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScrollText className="size-4" />
            Decisions
          </DialogTitle>
          <DialogDescription>
            Every call that reached the permission check: whether it ran, and whether the thread's
            mode or you decided it.
          </DialogDescription>
        </DialogHeader>
        {scope !== undefined && (
          <Suspense
            fallback={
              <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
                <Spinner /> Loading…
              </div>
            }
          >
            <DecisionsPage scope={scope} />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  )
}
