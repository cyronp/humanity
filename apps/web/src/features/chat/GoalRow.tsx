import {
  type GoalCommand,
  goalGoesOn,
  type GoalSpec,
  plural,
  type SessionId,
  type ThreadGoal,
} from "@humanity/contracts"
import { Pause, Play, Target, X } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { ShelfRow } from "./ComposerShelf.tsx"

export type GoalOptions = Omit<typeof GoalSpec.Type, "objective">

export const GOAL_OPTIONS: GoalOptions = { maxTurns: 10, delegate: true, checks: false }

const TURNS = [3, 5, 10, 20, 50]

export function GoalSetupRow({
  options,
  onChange,
}: {
  readonly options: GoalOptions
  readonly onChange: (options: GoalOptions) => void
}) {
  return (
    <ShelfRow
      role="group"
      label="Goal options"
      icon={<Target />}
      title="Goal"
      detail="goes on by itself until it is done."
    >
      <Toggle
        size="sm"
        pressed={options.delegate}
        onPressedChange={(delegate) => onChange({ ...options, delegate })}
      >
        Use other agents
      </Toggle>
      <Toggle
        size="sm"
        pressed={options.checks}
        onPressedChange={(checks) => onChange({ ...options, checks })}
      >
        Run checks
      </Toggle>
      <Select
        value={String(options.maxTurns)}
        onValueChange={(turns) => onChange({ ...options, maxTurns: Number(turns) })}
      >
        <SelectTrigger size="sm" className="text-2sm" aria-label="Most turns">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TURNS.map((turns) => (
            <SelectItem key={turns} value={String(turns)}>
              Up to {turns} turns
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </ShelfRow>
  )
}

export const goalLine = ({ status, turns, spec }: ThreadGoal): string => {
  switch (status) {
    case "running":
      return `Goal, turn ${turns} of ${spec.maxTurns}.`
    case "waiting":
      return "Goal, waiting for its agents."
    case "paused":
      return "Goal paused."
    case "completed":
      return `Goal done in ${plural(turns, "turn")}.`
    case "limit":
      return `Goal stopped after ${plural(turns, "turn")}.`
  }
}

export function GoalRow({
  sessionId,
  goal,
  busy,
  action,
}: {
  readonly sessionId: SessionId
  readonly goal: ThreadGoal
  readonly busy: boolean
  readonly action: {
    readonly run: (request: {
      readonly payload: { readonly sessionId: SessionId; readonly command: GoalCommand }
    }) => Promise<unknown>
    readonly pending: boolean
  }
}) {
  const { status, spec, turns } = goal
  const run = (command: GoalCommand) => void action.run({ payload: { sessionId, command } })
  const goesOn = goalGoesOn(status)
  return (
    <ShelfRow
      icon={<Target />}
      tone={status === "limit" ? "warning" : "muted"}
      title={goalLine(goal)}
      detail={spec.objective}
    >
      {goesOn ? (
        <Button
          type="button"
          variant="muted"
          size="xs"
          disabled={action.pending}
          onClick={() => run({ _tag: "pause" })}
        >
          <Pause />
          {status === "running" ? "Pause after this turn" : "Pause"}
        </Button>
      ) : status === "completed" ? null : (
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={action.pending || busy}
          onClick={() => run(turns < spec.maxTurns ? { _tag: "resume" } : { _tag: "start", spec })}
        >
          <Play />
          {turns < spec.maxTurns ? "Resume" : `${spec.maxTurns} more turns`}
        </Button>
      )}
      {!goesOn && (
        <IconButton
          type="button"
          variant="muted"
          size="icon-xs"
          label={status === "completed" ? "Dismiss" : "Drop the goal"}
          disabled={action.pending}
          onClick={() => run({ _tag: "clear" })}
        >
          <X />
        </IconButton>
      )}
    </ShelfRow>
  )
}
