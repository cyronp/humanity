import {
  type GoalCommand,
  goalGoesOn,
  type GoalSpec,
  plural,
  type SessionId,
  type ThreadGoal,
} from "@humanity/contracts"
import { Target } from "lucide-react"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { goalAtom } from "@/features/session/atoms"
import { reportFailure } from "@/features/session/threadFailure"
import { useAction } from "@/lib/useAction"
import { ShelfRow } from "./ComposerShelf.tsx"
import { NowAction, NowLine } from "./NowLine.tsx"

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
      urgency="doing"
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

export function GoalLine({
  sessionId,
  goal,
  busy,
}: {
  readonly sessionId: SessionId
  readonly goal: ThreadGoal
  readonly busy: boolean
}) {
  const { status, spec, turns } = goal
  const action = useAction(goalAtom)
  const run = async (command: GoalCommand) =>
    reportFailure(
      sessionId,
      "The goal was not changed.",
      await action.run({ payload: { sessionId, command } }),
    )
  const goesOn = goalGoesOn(status)
  return (
    <NowLine
      icon={<Target />}
      tone={status === "limit" ? "warning" : "muted"}
      title={goalLine(goal)}
      detail={spec.objective}
    >
      {goesOn ? (
        <NowAction disabled={action.pending} onClick={() => void run({ _tag: "pause" })}>
          {status === "running" ? "Pause after this turn" : "Pause"}
        </NowAction>
      ) : (
        <>
          {status !== "completed" && (
            <NowAction
              disabled={action.pending || busy}
              onClick={() =>
                void run(turns < spec.maxTurns ? { _tag: "resume" } : { _tag: "start", spec })
              }
            >
              {turns < spec.maxTurns ? "Resume" : `${spec.maxTurns} more turns`}
            </NowAction>
          )}
          <NowAction disabled={action.pending} onClick={() => void run({ _tag: "clear" })}>
            {status === "completed" ? "Dismiss" : "Drop"}
          </NowAction>
        </>
      )}
    </NowLine>
  )
}
