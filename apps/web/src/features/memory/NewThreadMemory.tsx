import { useAtomValue } from "@effect/atom-react"
import type { AgentProvider, ProjectId } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Brain } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { memorySelectionAtom, openMemories } from "./atoms.ts"
import { MemoryPicker } from "./MemoryPicker.tsx"

/** The memory a new thread starts with, to look at and trim before it is sent. */
export function NewThreadMemory({
  projectId,
  provider,
  excluded,
  onExcludedChange,
}: {
  readonly projectId: ProjectId
  readonly provider: AgentProvider
  readonly excluded: ReadonlyArray<string>
  readonly onExcludedChange: (excluded: ReadonlyArray<string>) => void
}) {
  const result = useAtomValue(
    memorySelectionAtom(JSON.stringify({ projectId, provider, excluded })),
  )
  if (!AsyncResult.isSuccess(result) || result.value.entries.length === 0) return null
  const { entries } = result.value
  const count = entries.filter((entry) => entry.state === "included").length
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="muted" size="sm">
          <Brain />
          {count === 0
            ? "No memory goes along"
            : `${count} ${count === 1 ? "memory goes" : "memories go"} along`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-96 max-w-[calc(100vw-1rem)]">
        <PopoverHeader>
          <PopoverTitle>Project memory for this thread</PopoverTitle>
        </PopoverHeader>
        <ScrollArea viewportClassName="max-h-72">
          <MemoryPicker
            selection={result.value}
            onToggle={(id, out) =>
              onExcludedChange(out ? [...excluded, id] : excluded.filter((each) => each !== id))
            }
          />
        </ScrollArea>
        <Button
          variant="ghost"
          size="xs"
          className="self-start"
          onClick={() => openMemories(projectId)}
        >
          Edit the memory
        </Button>
      </PopoverContent>
    </Popover>
  )
}
