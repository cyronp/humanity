import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bell } from "lucide-react"
import { useState } from "react"
import { Hint } from "@/components/Hint"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  AcknowledgeButton,
  briefingAtom,
  BriefingRow,
  useFreshBriefing,
} from "@/features/home/SinceAway"
import { inboxOpenAtom } from "@/features/review/ApprovalInbox"
import { FILTER_LABELS, filterEntries, UPDATE_FILTERS, type UpdateFilter } from "./triage.ts"

/** What happened, in the app itself. It works the same with desktop notifications off. */
export function UpdatesButton() {
  useFreshBriefing()
  const result = useAtomValue(briefingAtom)
  const openInbox = useAtomSet(inboxOpenAtom)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<UpdateFilter>("all")
  const entries = AsyncResult.isSuccess(result) ? result.value.entries : []
  if (entries.length === 0) return null
  const shown = filterEntries(entries, filter)
  const waiting = filterEntries(entries, "needs-me").length
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label="Updates" side="bottom">
        <PopoverTrigger asChild>
          <Button
            variant="muted"
            size="sm"
            className="shrink-0 gap-1.5 px-2 text-xs tabular-nums"
            aria-label={`Updates: ${entries.length}, ${waiting} need you`}
          >
            <Bell />
            {entries.length > 99 ? "99+" : entries.length}
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="start" className="w-104 max-w-[calc(100vw-1rem)] gap-2">
        <div className="flex items-center justify-between gap-2">
          <PopoverHeader>
            <PopoverTitle>Updates</PopoverTitle>
          </PopoverHeader>
          <AcknowledgeButton entries={entries} />
        </div>
        <Pills
          label="Show"
          value={filter}
          onChange={setFilter}
          options={UPDATE_FILTERS.map((value) => ({ value, label: FILTER_LABELS[value] }))}
        />
        <ScrollArea viewportClassName="max-h-80">
          {shown.length === 0 ? (
            <p className="py-4 text-center text-2sm text-muted-foreground">Nothing here.</p>
          ) : (
            <ul>
              {shown.map((entry) => (
                <BriefingRow key={entry.id} entry={entry} onOpened={() => setOpen(false)} />
              ))}
            </ul>
          )}
        </ScrollArea>
        {waiting > 1 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOpen(false)
              openInbox(true)
            }}
          >
            Answer them in the approval inbox
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
