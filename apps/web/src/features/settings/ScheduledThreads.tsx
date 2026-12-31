import { useAtomValue } from "@effect/atom-react"
import { describeWhen, type ScheduledTask } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { X } from "lucide-react"
import { useId } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { projectsAtom } from "@/features/projects/atoms"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { SettingsRow, SettingsRows } from "./SettingsLayout.tsx"

const schedulesAtom = HumanityClient.query("App.schedules", undefined, {
  reactivityKeys: [keys.schedules],
})

const removeScheduleAtom = HumanityClient.mutation("App.removeSchedule")

const whenOf = (task: ScheduledTask): string =>
  task.nextRunAt === null ? "Did not run" : describeWhen(task.nextRunAt, task.repeat)

export function ScheduledThreads() {
  const labelId = useId()
  const result = useAtomValue(schedulesAtom)
  const projects = useAtomValue(projectsAtom)
  const { run: remove, error, pending } = useAction(removeScheduleAtom)
  const tasks = AsyncResult.isSuccess(result) ? result.value : []
  const names = new Map(
    (AsyncResult.isSuccess(projects) ? projects.value : []).map((project) => [
      project.id as string,
      project.name,
    ]),
  )
  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SettingsRow
          label="Scheduled threads"
          labelId={labelId}
          detail={
            tasks.length === 0
              ? "None. Ask an agent to schedule one"
              : "They start while Humanity is open"
          }
          stacked={tasks.length > 0}
        >
          {tasks.length > 0 && (
            <ul aria-labelledby={labelId} className="flex flex-col divide-y divide-border/60">
              {tasks.map((task) => (
                <li key={task.id} className="flex min-w-0 items-center gap-3 py-2">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-2sm" title={task.prompt}>
                      {task.title}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[names.get(task.projectId), whenOf(task)].filter(Boolean).join(" · ")}
                    </span>
                    {task.problem !== null && (
                      <span className="text-xs wrap-anywhere text-destructive">{task.problem}</span>
                    )}
                  </div>
                  <IconButton
                    variant="ghost"
                    size="icon-sm"
                    label={`Cancel ${task.title}`}
                    disabled={pending}
                    onClick={() =>
                      void remove({ payload: { id: task.id }, reactivityKeys: [keys.schedules] })
                    }
                  >
                    <X />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
        </SettingsRow>
      </SettingsRows>
      {error !== undefined && <ErrorNote title="It was not canceled" message={error} />}
    </div>
  )
}
