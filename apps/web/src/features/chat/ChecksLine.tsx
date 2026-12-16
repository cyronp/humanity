import { type MessageContent, plural } from "@humanity/contracts"
import { cn } from "cn"
import { CircleAlert, CircleCheck, ListChecks } from "lucide-react"
import { ResultChip } from "@/features/session/ChecksBar"
import { failedResults, resultsTone } from "@/features/session/checks"

const TRIGGER: Readonly<Record<"human" | "agent" | "auto", string>> = {
  auto: "Checks after this turn",
  human: "Checks you ran",
  agent: "Checks the agent ran",
}

export function ChecksLine({
  content,
}: {
  readonly content: Extract<MessageContent, { _tag: "checks" }>
}) {
  const tone = resultsTone(content.results)
  const failed = failedResults(content.results).length
  const Icon = tone === "passed" ? CircleCheck : tone === "failed" ? CircleAlert : ListChecks
  return (
    <div
      role="status"
      className={cn(
        "my-1 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs",
        tone === "failed" && "border-destructive/40 bg-destructive/5",
      )}
    >
      <Icon
        className={cn(
          "size-4 shrink-0",
          tone === "passed" && "text-success",
          tone === "failed" && "text-destructive",
          tone === "unsure" && "text-warning",
        )}
      />
      <span className="font-medium">{TRIGGER[content.trigger]}</span>
      <span className="text-muted-foreground">
        {failed === 0
          ? tone === "passed"
            ? "all passed"
            : "ended without saying how"
          : `${plural(failed, "check")} failed · the agent reads why with your next message`}
      </span>
      <span className="flex flex-wrap gap-1.5 sm:ml-auto">
        {content.results.map((result) => (
          <ResultChip key={result.suite} result={result} />
        ))}
      </span>
    </div>
  )
}
