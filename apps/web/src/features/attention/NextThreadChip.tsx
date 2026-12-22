import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { modShortcut } from "@/lib/shortcuts"
import { useNextThread } from "./useNextThread.ts"

export function NextThreadChip() {
  const { elsewhere, next, jump } = useNextThread()
  if (next === undefined || elsewhere === 0) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          onClick={jump}
          aria-label={`${elsewhere} more ${elsewhere === 1 ? "thread needs" : "threads need"} you. Go to ${next.title}`}
          className="gap-2 rounded-full pl-2.5 font-normal @3xl/header:pr-1.5"
        >
          <span aria-hidden className="size-1.5 rounded-full bg-warning" />
          <span className="tabular-nums">
            {elsewhere} more
            <span className="@max-3xl/header:hidden"> need{elsewhere === 1 && "s"} you</span>
          </span>
          <Kbd className="h-4.5 rounded-full px-1.5 text-2xs @max-3xl/header:hidden">
            {modShortcut("J")}
          </Kbd>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">Next: {next.title}</TooltipContent>
    </Tooltip>
  )
}
