import {
  type CheckSuite,
  type DiscoveredCheck,
  MAX_CHECK_SUITES,
  MAX_SUITE_COMMAND_LENGTH,
  plural,
} from "@humanity/contracts"
import { ChevronRight, Folder, Sparkles } from "lucide-react"
import { cn } from "cn"
import { useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { buildCheckDrafts, type CheckDraft, mergeSelectedChecks } from "./checkSetup.ts"

const CATEGORY_LABEL: Readonly<Record<DiscoveredCheck["category"], string>> = {
  lint: "Lint",
  typecheck: "Typecheck",
  test: "Test",
  build: "Build",
  e2e: "E2E",
}

export function CheckSetupPicker({
  suggestions,
  existing,
  initialAutoVerify,
  submitLabel,
  skipLabel,
  saving,
  onSave,
  onSkip,
}: {
  readonly suggestions: ReadonlyArray<DiscoveredCheck>
  readonly existing: ReadonlyArray<CheckSuite>
  readonly initialAutoVerify: boolean
  readonly submitLabel: string
  readonly skipLabel?: string | undefined
  readonly saving?: boolean | undefined
  readonly onSave: (suites: ReadonlyArray<CheckSuite>, autoVerify: boolean) => void
  readonly onSkip?: (() => void) | undefined
}) {
  const [drafts, setDrafts] = useState<ReadonlyArray<CheckDraft>>(() =>
    buildCheckDrafts(suggestions, existing),
  )
  const [autoVerify, setAutoVerify] = useState(initialAutoVerify)
  const [error, setError] = useState<string>()

  const rootDrafts = useMemo(
    () => drafts.filter((draft) => draft.suggestion.workingFolder === "."),
    [drafts],
  )
  const packageDrafts = useMemo(
    () => drafts.filter((draft) => draft.suggestion.workingFolder !== "."),
    [drafts],
  )
  const [showPackages, setShowPackages] = useState(rootDrafts.length === 0)

  const updateDraft = (key: string, patch: Partial<CheckDraft>) => {
    setError(undefined)
    setDrafts((prev) => prev.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)))
  }

  const selectedCount = drafts.filter((draft) => draft.selected && !draft.alreadyConfigured).length
  const remainingSlots = Math.max(0, MAX_CHECK_SUITES - existing.length)

  const handleSave = () => {
    const result = mergeSelectedChecks(existing, drafts)
    if (result.error !== undefined) {
      setError(result.error)
      return
    }
    if (result.added === 0) {
      onSkip?.()
      return
    }
    const nextAutoVerify = autoVerify && result.merged.some((suite) => suite.autoRun)
    onSave(result.merged, nextAutoVerify)
  }

  if (suggestions.length === 0) {
    return (
      <div className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
        No npm check scripts were found in this repository. You can add checks manually below.
      </div>
    )
  }

  const allAlreadyAdded = drafts.every((draft) => draft.alreadyConfigured)

  return (
    <div className="space-y-2.5 rounded-xl border border-border/80 bg-muted/25 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium text-2sm text-foreground">
          <Sparkles className="size-3.5 text-primary" />
          <span>Suggested checks from package.json</span>
        </div>
        <span className="text-muted-foreground">
          Reviewed before saving · no scripts were executed
        </span>
      </div>

      {allAlreadyAdded ? (
        <p className="text-muted-foreground">
          Every discovered npm check is already configured for this project.
        </p>
      ) : (
        <>
          <div className="space-y-1.5">
            {rootDrafts.map((draft) => (
              <DraftRow key={draft.key} draft={draft} onChange={updateDraft} />
            ))}
          </div>

          {packageDrafts.length > 0 && (
            <div className="space-y-1.5">
              {rootDrafts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPackages((open) => !open)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <ChevronRight
                    className={cn("size-3.5 transition-transform", showPackages && "rotate-90")}
                  />
                  <span>
                    {showPackages ? "Hide" : "Show"}{" "}
                    {plural(packageDrafts.length, "package script")}
                  </span>
                </button>
              )}
              {showPackages && (
                <div className="max-h-56 space-y-1.5 overflow-auto pr-0.5">
                  {packageDrafts.map((draft) => (
                    <DraftRow key={draft.key} draft={draft} onChange={updateDraft} />
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedCount > remainingSlots && (
            <p className="text-warning">
              Projects can have up to {MAX_CHECK_SUITES} checks ({remainingSlots} slot
              {remainingSlots === 1 ? "" : "s"} remaining).
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Switch
                aria-label="Verify after each turn"
                checked={autoVerify}
                onCheckedChange={setAutoVerify}
              />
              <span>Verify after turns that change files</span>
            </label>
            <div className="flex items-center gap-1.5">
              {onSkip !== undefined && (
                <Button variant="ghost" size="sm" onClick={onSkip} disabled={saving}>
                  {skipLabel ?? "Dismiss"}
                </Button>
              )}
              <Button size="sm" disabled={selectedCount === 0 || saving} onClick={handleSave}>
                {submitLabel}
                {selectedCount > 0 ? ` (${selectedCount})` : ""}
              </Button>
            </div>
          </div>
        </>
      )}

      {error !== undefined && <ErrorNote title="Could not save suggested checks" message={error} />}
    </div>
  )
}

function DraftRow({
  draft,
  onChange,
}: {
  readonly draft: CheckDraft
  readonly onChange: (key: string, patch: Partial<CheckDraft>) => void
}) {
  const { suggestion } = draft
  const disabled = draft.alreadyConfigured
  return (
    <div
      className={cn(
        "rounded-lg border border-border/60 bg-background/80 p-2",
        disabled && "opacity-60",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox
          aria-label={`Select ${draft.name}`}
          checked={draft.selected}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(draft.key, { selected: checked === true })}
        />
        <Input
          aria-label={`Name for ${suggestion.scriptName}`}
          className="h-7 w-32 font-mono text-xs"
          value={draft.name}
          disabled={disabled}
          onChange={(event) => onChange(draft.key, { name: event.target.value })}
        />
        <Input
          aria-label={`Command for ${draft.name}`}
          className="h-7 min-w-44 flex-1 font-mono text-xs"
          value={draft.command}
          maxLength={MAX_SUITE_COMMAND_LENGTH}
          disabled={disabled}
          onChange={(event) => onChange(draft.key, { command: event.target.value })}
        />
        <div className="flex items-center gap-1.5">
          <Label className="text-[11px] font-normal text-muted-foreground">After turns</Label>
          <Switch
            aria-label={`Run ${draft.name} after turns`}
            checked={draft.autoRun}
            disabled={disabled || !draft.selected}
            onCheckedChange={(autoRun) => onChange(draft.key, { autoRun })}
          />
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-6 text-[11px] text-muted-foreground">
        <span className="rounded bg-muted px-1.5 py-0.25 font-medium text-foreground">
          {CATEGORY_LABEL[suggestion.category]}
        </span>
        <span className="inline-flex items-center gap-1 font-mono">
          <Folder className="size-3" />
          {suggestion.workingFolder === "." ? "root" : suggestion.workingFolder}
        </span>
        <span className="truncate font-mono opacity-80" title={suggestion.scriptBody}>
          {suggestion.scriptName}: {suggestion.scriptBody}
        </span>
        {draft.alreadyConfigured && (
          <span className="ml-auto rounded bg-muted px-1.5 py-0.25 font-medium">Already added</span>
        )}
      </div>
    </div>
  )
}
