import {
  type ArenaCandidateEvaluation,
  type ArenaSuiteEvaluation,
  formatDuration,
} from "@humanity/contracts"
import { cn } from "cn"
import { AlertTriangle, FileDiff as FileDiffIcon, X } from "lucide-react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { suiteStatusLabel, suiteTone, tonePillClass } from "./arena.ts"

export function ArenaEvidenceDrawer({
  modelName,
  evaluation,
  suite,
  onOpenFile,
  onClose,
}: {
  readonly modelName: string
  readonly evaluation: ArenaCandidateEvaluation
  readonly suite: ArenaSuiteEvaluation | undefined
  readonly onOpenFile: (filePath: string) => void
  readonly onClose: () => void
}) {
  const result = suite?.candidate ?? null
  return (
    <div
      className="mx-1 mt-1 rounded-xl border bg-background/80 p-3 text-xs"
      role="region"
      aria-label={`Verification evidence for ${modelName}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{modelName}</span>
          {suite !== undefined && (
            <>
              <span className="font-mono text-muted-foreground">{suite.suite}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-medium",
                  tonePillClass(suiteTone(suite.comparison)),
                )}
              >
                {suiteStatusLabel(suite.comparison)}
              </span>
              {suite.baselineOutcome !== null && (
                <span className="text-muted-foreground">Baseline: {suite.baselineOutcome}</span>
              )}
              {result?.durationMs != null && (
                <span className="text-muted-foreground">{formatDuration(result.durationMs)}</span>
              )}
              {result?.exitCode != null && (
                <span className="text-muted-foreground">Exit {result.exitCode}</span>
              )}
            </>
          )}
        </div>
        <Hint label="Close">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Close evidence"
            onClick={onClose}
            className="shrink-0"
          >
            <X className="size-3.5" />
          </Button>
        </Hint>
      </div>

      {evaluation.comparabilityNote !== null && (
        <p className="mt-1.5 text-muted-foreground">{evaluation.comparabilityNote}</p>
      )}
      {evaluation.error !== null && (
        <p role="alert" className="mt-1.5 text-destructive">
          {evaluation.error}
        </p>
      )}

      {evaluation.tamperedPaths.length > 0 && (
        <div className="mt-2 rounded-lg border border-warning/30 bg-warning/10 p-2">
          <div className="flex items-center gap-1.5 font-medium text-warning">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>
              Modified baseline{" "}
              {evaluation.tamperedPaths.length === 1 ? "test/harness" : "tests/harness"}
              {evaluation.baselineTestsPreserved
                ? " · evaluated against preserved baseline tests"
                : ""}
            </span>
          </div>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {evaluation.tamperedPaths.map((item) => (
              <li key={item.path}>
                <button
                  type="button"
                  onClick={() => onOpenFile(item.path)}
                  className="inline-flex items-center gap-1 rounded-md bg-background/80 px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent"
                >
                  <FileDiffIcon className="size-3 shrink-0" />
                  <span>{item.path}</span>
                  <span className="text-muted-foreground">
                    ({item.kind}, {item.change})
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result !== null && (
        <div className="mt-2 space-y-1.5">
          <code className="block break-all text-[11px] text-muted-foreground">
            {result.command}
          </code>
          {result.output !== "" && (
            <pre className="max-h-44 overflow-auto rounded-lg bg-muted/60 p-2 font-mono text-[11px] whitespace-pre-wrap break-all">
              {result.output}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
