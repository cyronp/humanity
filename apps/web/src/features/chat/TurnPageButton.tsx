import { Images } from "lucide-react"
import { useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { type PageShot, useTurnPageShots } from "@/features/browser/pageShots"

export function TurnPageButton({ resultId }: { readonly resultId: string | undefined }) {
  const shots = useTurnPageShots(resultId)
  const [open, setOpen] = useState(false)
  if (shots === undefined) return null
  return (
    <>
      <button
        type="button"
        className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={() => setOpen(true)}
        title="Show the Browser's page before and after this turn"
      >
        <Images className="size-3.5" />
        Page
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>The page before and after this turn</DialogTitle>
            <DialogDescription>
              Screenshots of the Browser's open page, taken when the turn started and when it ended.
              They are kept in this window only.
            </DialogDescription>
          </DialogHeader>
          <div className="well grid min-h-0 gap-3 p-3.5 smooth-16 sm:grid-cols-2">
            <Shot label="Before" shot={shots.before} />
            <Shot label="After" shot={shots.after} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Shot({ label, shot }: { readonly label: string; readonly shot: PageShot }) {
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="flex min-w-0 items-baseline gap-2 text-xs">
        <span className="font-medium">{label}</span>
        <span className="min-w-0 truncate text-muted-foreground">{shot.url}</span>
      </figcaption>
      <img
        src={shot.image}
        alt={`The page ${label.toLowerCase()} this turn`}
        className="max-h-[60vh] w-full rounded-lg border object-contain object-top"
      />
    </figure>
  )
}
