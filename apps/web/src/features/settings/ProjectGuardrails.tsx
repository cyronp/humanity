import {
  isRulePattern,
  MAX_PERMISSION_RULES,
  MAX_RULE_PATTERN_LENGTH,
  type PermissionRule,
  type Project,
  RULE_ACTION_LABELS,
  type RuleAction,
  type RuleKind,
  type SpendCaps,
} from "@humanity/contracts"
import { cn } from "cn"
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react"
import { useId, useState } from "react"
import { CommitInput } from "@/components/CommitInput"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useProjectSettings } from "./ProjectOptions.tsx"
import { SettingsGroup, SettingsRow, SettingsRows } from "./SettingsLayout.tsx"

const ACTIONS: ReadonlyArray<RuleAction> = ["deny", "ask", "allow"]

const KINDS: ReadonlyArray<{ readonly value: RuleKind; readonly label: string }> = [
  { value: "command", label: "Command" },
  { value: "mcp", label: "MCP tool" },
]

const ACTION_TONE: Readonly<Record<RuleAction, string>> = {
  deny: "text-destructive",
  ask: "text-amber-600 dark:text-amber-400",
  allow: "text-emerald-600 dark:text-emerald-400",
}

export const moveRule = (
  rules: ReadonlyArray<PermissionRule>,
  index: number,
  by: -1 | 1,
): ReadonlyArray<PermissionRule> => {
  const target = index + by
  if (target < 0 || target >= rules.length) return rules
  const next = [...rules]
  const [moved] = next.splice(index, 1)
  if (moved === undefined) return rules
  next.splice(target, 0, moved)
  return next
}

function RuleRow({
  rule,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  readonly rule: PermissionRule
  readonly index: number
  readonly count: number
  readonly onChange: (rule: PermissionRule) => void
  readonly onMove: (by: -1 | 1) => void
  readonly onRemove: () => void
}) {
  const [invalid, setInvalid] = useState(false)
  return (
    <li className="flex flex-wrap items-center gap-2 py-2" data-rule={rule.pattern}>
      <Select
        value={rule.action}
        onValueChange={(value) => onChange({ ...rule, action: value as RuleAction })}
      >
        <SelectTrigger
          size="sm"
          className={cn("w-24 font-medium", ACTION_TONE[rule.action])}
          aria-label="What the rule does"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ACTIONS.map((action) => (
            <SelectItem key={action} value={action}>
              {RULE_ACTION_LABELS[action]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={rule.kind}
        onValueChange={(value) => onChange({ ...rule, kind: value as RuleKind })}
      >
        <SelectTrigger size="sm" className="w-28" aria-label="What the rule matches">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {KINDS.map((kind) => (
            <SelectItem key={kind.value} value={kind.value}>
              {kind.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CommitInput
        aria-label="Pattern"
        aria-invalid={invalid}
        className="h-8 min-w-40 flex-1 font-mono text-xs"
        maxLength={MAX_RULE_PATTERN_LENGTH}
        value={rule.pattern}
        revertOnEscape
        onCommit={(next) => {
          if (!isRulePattern(next)) {
            setInvalid(true)
            return false
          }
          setInvalid(false)
          if (next !== rule.pattern) onChange({ ...rule, pattern: next })
        }}
      />
      <div className="flex items-center gap-0.5">
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Move up"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          <ArrowUp />
        </IconButton>
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Move down"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          <ArrowDown />
        </IconButton>
        <IconButton variant="ghost" size="icon-xs" label="Delete rule" onClick={onRemove}>
          <Trash2 />
        </IconButton>
      </div>
    </li>
  )
}

export function ProjectRules({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const rules = project.settings.permissionRules
  const save = (permissionRules: ReadonlyArray<PermissionRule>) => void change({ permissionRules })

  return (
    <SettingsGroup title="Permission rules">
      <p className="max-w-prose text-sm text-muted-foreground">
        Decide a command or an MCP tool before the thread's mode does, in every thread of this
        project. A pattern uses <span className="font-mono">*</span> for any text, as in{" "}
        <span className="font-mono">npm test*</span>. Deny and Ask win over Allow, and Allow only
        covers a single command, never one chained with <span className="font-mono">&&</span>,{" "}
        <span className="font-mono">|</span> or <span className="font-mono">;</span>. Protected
        paths, sensitive files and secrets still ask.
      </p>
      {rules.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
          No rules yet. Add one here, or choose "Allow matching" when a thread asks.
        </p>
      ) : (
        <ul className="flex flex-col divide-y border-y" aria-label="Permission rules">
          {rules.map((rule, index) => (
            <RuleRow
              key={`${index}:${rule.action}:${rule.kind}:${rule.pattern}`}
              rule={rule}
              index={index}
              count={rules.length}
              onChange={(next) => save(rules.map((each, at) => (at === index ? next : each)))}
              onMove={(by) => save(moveRule(rules, index, by))}
              onRemove={() => save(rules.filter((_, at) => at !== index))}
            />
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          disabled={rules.length >= MAX_PERMISSION_RULES}
          onClick={() => save([...rules, { action: "ask", kind: "command", pattern: "git push*" }])}
        >
          <Plus />
          Add a rule
        </Button>
      </div>
      {error !== undefined && <ErrorNote title="The rules were not saved" message={error} />}
    </SettingsGroup>
  )
}

type CapKey = keyof SpendCaps

const CAPS: ReadonlyArray<{
  readonly key: CapKey
  readonly label: string
  readonly detail: string
  readonly unit: "usd" | "tokens"
}> = [
  {
    key: "threadUsd",
    label: "Per thread, in dollars",
    detail: "What one thread may spend, by the cost its CLI reports.",
    unit: "usd",
  },
  {
    key: "dailyUsd",
    label: "Per day, in dollars",
    detail: "What all the project's threads may spend since midnight.",
    unit: "usd",
  },
  {
    key: "threadTokens",
    label: "Per thread, in tokens",
    detail: "Input and output tokens of one thread.",
    unit: "tokens",
  },
  {
    key: "dailyTokens",
    label: "Per day, in tokens",
    detail: "Input and output tokens of all the project's threads since midnight.",
    unit: "tokens",
  },
]

export const parseCap = (text: string, unit: "usd" | "tokens"): number | null | undefined => {
  const trimmed = text.trim().replace(/^\$/, "").replaceAll(",", "").replaceAll("_", "")
  if (trimmed === "") return null
  const match = /^(\d+(?:\.\d+)?)\s*([kKmM]?)$/.exec(trimmed)
  if (match === null) return undefined
  const base = Number(match[1])
  const scale = match[2]?.toLowerCase() === "k" ? 1000 : match[2]?.toLowerCase() === "m" ? 1e6 : 1
  const value = base * scale
  if (!Number.isFinite(value) || value <= 0) return undefined
  return unit === "tokens" ? Math.round(value) : Math.round(value * 100) / 100
}

const capText = (value: number | null, unit: "usd" | "tokens") =>
  value === null ? "" : unit === "usd" ? value.toFixed(2) : String(value)

export function ProjectSpendCaps({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const caps = project.settings.spendCaps
  const baseId = useId()
  const [invalid, setInvalid] = useState<CapKey>()

  return (
    <SettingsGroup title="Spend caps">
      <p className="max-w-prose text-sm text-muted-foreground">
        Once a cap is reached, a thread finishes its turn and holds the next message until you raise
        the cap. Empty leaves no cap.
      </p>
      <SettingsRows>
        {CAPS.map((cap) => (
          <SettingsRow
            key={cap.key}
            label={cap.label}
            labelId={`${baseId}-${cap.key}`}
            detail={invalid === cap.key ? "Use a number above zero, such as 25 or 2m." : cap.detail}
          >
            <div className="flex items-center gap-1.5">
              {cap.unit === "usd" && <span className="text-sm text-muted-foreground">$</span>}
              <CommitInput
                aria-labelledby={`${baseId}-${cap.key}`}
                aria-invalid={invalid === cap.key}
                className="w-32 text-right font-mono text-xs tabular-nums"
                placeholder="No cap"
                inputMode="decimal"
                value={capText(caps[cap.key], cap.unit)}
                revertOnEscape
                onCommit={(next) => {
                  const parsed = parseCap(next, cap.unit)
                  if (parsed === undefined) {
                    setInvalid(cap.key)
                    return false
                  }
                  setInvalid(undefined)
                  if (parsed !== caps[cap.key]) {
                    void change({ spendCaps: { ...caps, [cap.key]: parsed } })
                  }
                }}
              />
            </div>
          </SettingsRow>
        ))}
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The cap was not saved" message={error} />}
    </SettingsGroup>
  )
}
