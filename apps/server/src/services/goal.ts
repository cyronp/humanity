import type { ThreadGoal } from "@humanity/contracts"

type GoalSignal = "complete" | "continue" | "pause"

const SIGNAL_LINE =
  "End your reply with one of these on a line of its own: GOAL_COMPLETE when all the requested work is done, GOAL_CONTINUE when you can go on without me, GOAL_PAUSE when you need my input."

const checksLine = (goal: ThreadGoal) =>
  goal.spec.checks
    ? "Run applicable checks."
    : "Skip code checks and verification unless I explicitly request them."

const DELEGATE_LINE =
  "You may split the work between agents with open_thread if it is enabled: give each a self-contained task, use worktree: true for threads that edit files at the same time, and pass `after` when a task needs another one's result. You do not have to wait for them: end your turn with GOAL_CONTINUE, and I send you their results once they all stopped. Integrate those before you finish."

export const goalPrompt = (goal: ThreadGoal) =>
  [
    "Goal (" + goal.turns + "/" + goal.spec.maxTurns + " turns)",
    goal.spec.objective,
    goal.spec.delegate ? DELEGATE_LINE : "Work in this thread without delegating.",
    checksLine(goal),
    SIGNAL_LINE,
  ].join("\n\n")

export const goalReminder = (goal: ThreadGoal) =>
  [
    "[Humanity] A goal is still going on in this thread. Take the human's message into account and keep working on it:",
    goal.spec.objective,
    checksLine(goal),
    SIGNAL_LINE,
  ].join("\n\n")

export const goalSignal = (reply: string): GoalSignal | undefined => {
  const last = reply.trim().split(/\r?\n/).at(-1) ?? ""
  const word = /^[\s*_`>#-]*GOAL_(COMPLETE|CONTINUE|PAUSE)[\s*_`.!]*$/.exec(last)?.[1]
  return word === undefined ? undefined : (word.toLowerCase() as GoalSignal)
}

export const advanceGoal = (
  goal: ThreadGoal,
  reply: string,
  team: {
    readonly working: boolean
    readonly unread: boolean
  },
): ThreadGoal => {
  if (goal.status !== "running") return goal
  const signal = goalSignal(reply)
  if (signal === "pause") return { ...goal, status: "paused" }
  if (signal === "complete" && !team.working && !team.unread)
    return { ...goal, status: "completed" }
  if (goal.turns >= goal.spec.maxTurns) return { ...goal, status: "limit" }
  if (team.working) return { ...goal, status: "waiting" }
  if (signal === undefined && !team.unread) return { ...goal, status: "paused" }
  return { ...goal, turns: goal.turns + 1 }
}
