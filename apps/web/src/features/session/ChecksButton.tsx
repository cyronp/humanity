import { useAtomSet } from "@effect/atom-react"
import {
  type CheckSuite,
  checkSuitesOf,
  type Session,
  effectiveSettingsOf,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ListChecks, LoaderCircle } from "lucide-react"
import { useCallback } from "react"
import { IconButton } from "@/components/IconButton"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useProject } from "@/features/projects/useProject"
import { openSettings } from "@/features/settings/settings"
import { setProjectSettingsAtom } from "@/features/projects/atoms"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { runChecksAtom } from "./atoms.ts"
import { checksRunning, setChecksState, useChecksState } from "./checks.ts"

export const useRunChecks = (session: Session) => {
  const run = useAtomSet(runChecksAtom, { mode: "promiseExit" })
  const suites = useCheckSuites(session)
  return useCallback(
    async (suite?: string) => {
      if (checksRunning(session.id)) return
      setChecksState(session.id, {
        _tag: "running",
        suites: suite === undefined ? suites.map((each) => each.name) : [suite],
      })
      const exit = await run({ payload: { sessionId: session.id, suite: suite ?? null } })
      setChecksState(
        session.id,
        Exit.isSuccess(exit)
          ? { _tag: "done", results: exit.value }
          : { _tag: "error", message: describeCause(exit.cause) },
      )
    },
    [run, session.id, suites],
  )
}

const NO_SUITES: ReadonlyArray<CheckSuite> = []

export const useCheckSuites = (session: Session): ReadonlyArray<CheckSuite> => {
  const project = useProject(session.projectId)
  return AsyncResult.isSuccess(project) && project.value !== undefined && project.value !== null
    ? checkSuitesOf(effectiveSettingsOf(project.value))
    : NO_SUITES
}

export function ChecksButton({ session }: { readonly session: Session }) {
  const suites = useCheckSuites(session)
  const project = useProject(session.projectId)
  const { run: save } = useAction(setProjectSettingsAtom)
  const settings =
    AsyncResult.isSuccess(project) && project.value !== undefined && project.value !== null
      ? project.value.settings
      : undefined
  const state = useChecksState(session.id)
  const runChecks = useRunChecks(session)
  const running = state?._tag === "running"
  if (session.status === "ended") return null
  const icon = running ? <LoaderCircle className="animate-spin" /> : <ListChecks />
  if (suites.length === 0) {
    return (
      <IconButton
        variant="ghost"
        size="icon-sm"
        label="Set up checks for this project"
        onClick={() => openSettings("projects", session.projectId)}
        tooltip="Set up checks for this project in Settings, under Projects."
      >
        {icon}
      </IconButton>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          variant="ghost"
          size="icon-sm"
          label={running ? "Running the checks…" : "Run checks"}
          disabled={running}
          tooltip={`Run checks: ${suites.map((suite) => suite.name).join(", ")}`}
        >
          {icon}
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem onSelect={() => void runChecks()}>
          <ListChecks />
          Run all checks
        </DropdownMenuItem>
        {suites.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              One suite
            </DropdownMenuLabel>
          </>
        )}
        {suites.length > 1 &&
          suites.map((suite) => (
            <DropdownMenuItem key={suite.name} onSelect={() => void runChecks(suite.name)}>
              <span className="font-mono text-xs">{suite.name}</span>
              <span className="ml-auto truncate pl-3 font-mono text-xs text-muted-foreground">
                {suite.command}
              </span>
            </DropdownMenuItem>
          ))}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={settings?.autoVerify ?? false}
          disabled={settings === undefined || !suites.some((suite) => suite.autoRun)}
          onCheckedChange={(autoVerify) => {
            if (settings === undefined) return
            void save({
              payload: { projectId: session.projectId, settings: { ...settings, autoVerify } },
              reactivityKeys: [keys.projects],
            })
          }}
        >
          Verify after each turn
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem onSelect={() => openSettings("projects", session.projectId)}>
          Edit checks…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
