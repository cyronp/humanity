import {
  type CheckSuite,
  checkSuitesOf,
  isSuiteName,
  MAX_CHECK_SUITES,
  MAX_SUITE_COMMAND_LENGTH,
  type Project,
} from "@humanity/contracts"
import { Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { CommitInput } from "@/components/CommitInput"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { setProjectSettingsAtom } from "@/features/projects/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"

const SUGGESTED: ReadonlyArray<string> = ["typecheck", "lint", "test", "build", "e2e"]

const nextName = (suites: ReadonlyArray<CheckSuite>) =>
  SUGGESTED.find((name) => !suites.some((suite) => suite.name === name)) ??
  `check-${suites.length + 1}`

export function ProjectChecks({ project }: { readonly project: Project }) {
  const { run: save, error } = useAction(setProjectSettingsAtom)
  const [nameError, setNameError] = useState<string>()
  const suites = checkSuitesOf(project.settings)
  const saveSuites = (
    checks: ReadonlyArray<CheckSuite>,
    autoVerify = project.settings.autoVerify,
  ) =>
    void save({
      payload: {
        projectId: project.id,
        settings: { ...project.settings, checks, checkScript: null, autoVerify },
      },
      reactivityKeys: [keys.projects],
    })
  const update = (index: number, patch: Partial<CheckSuite>) =>
    saveSuites(suites.map((suite, at) => (at === index ? { ...suite, ...patch } : suite)))

  return (
    <SettingsGroup title="Checks">
      <p className="text-sm text-muted-foreground">
        Named commands the thread runs to verify its work: Run checks in Source control, the
        agent&apos;s run_checks tool, and after each turn when you turn that on. Each runs in a
        terminal of the thread, as you, like a command you typed.
      </p>
      <div className="flex flex-col gap-1.5" role="list" aria-label="Check suites">
        {suites.length > 0 && (
          <div className="grid grid-cols-[9rem_1fr_auto_auto] items-center gap-2 px-1 text-xs text-muted-foreground">
            <span>Name</span>
            <span>Command</span>
            <span>After turns</span>
            <span className="sr-only">Remove</span>
          </div>
        )}
        {suites.map((suite, index) => (
          <div
            key={`${suite.name}-${index}`}
            role="listitem"
            className="grid grid-cols-[9rem_1fr_auto_auto] items-center gap-2"
          >
            <CommitInput
              aria-label="Suite name"
              className="h-8 font-mono text-xs"
              value={suite.name}
              revertOnEscape
              onCommit={(next) => {
                if (next === suite.name) return
                if (!isSuiteName(next)) {
                  setNameError(
                    "A suite's name is letters, numbers, dots, dashes, colons and underscores, up to 40 characters.",
                  )
                  return false
                }
                if (suites.some((other, at) => at !== index && other.name === next)) {
                  setNameError(`Another suite is already named ${next}.`)
                  return false
                }
                setNameError(undefined)
                update(index, { name: next })
              }}
            />
            <CommitInput
              aria-label={`Command of ${suite.name}`}
              className="h-8 font-mono text-xs"
              value={suite.command}
              maxLength={MAX_SUITE_COMMAND_LENGTH}
              placeholder="npm test"
              revertOnEscape
              onCommit={(next) => {
                if (next === suite.command) return
                if (next === "") return false
                update(index, { command: next })
              }}
            />
            <div className="flex w-[4.5rem] justify-center">
              <Switch
                aria-label={`Run ${suite.name} after turns that change files`}
                checked={suite.autoRun}
                onCheckedChange={(autoRun) => update(index, { autoRun })}
              />
            </div>
            <IconButton
              variant="ghost"
              size="icon-sm"
              label={`Remove ${suite.name}`}
              onClick={() => saveSuites(suites.filter((_, at) => at !== index))}
            >
              <Trash2 />
            </IconButton>
          </div>
        ))}
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={suites.length >= MAX_CHECK_SUITES}
            onClick={() => {
              const name = nextName(suites)
              saveSuites([...suites, { name, command: `npm run ${name}`, autoRun: true }])
            }}
          >
            <Plus />
            Add a check
          </Button>
        </div>
      </div>
      <SettingsRows>
        <SwitchSetting
          label="Verify after each turn"
          detail="When a turn changes files, the suites marked After turns run on their own, and the result shows in the chat. The agent reads it with your next message."
          checked={project.settings.autoVerify}
          disabled={!suites.some((suite) => suite.autoRun)}
          onCheckedChange={(autoVerify) => saveSuites(suites, autoVerify)}
        />
      </SettingsRows>
      {nameError !== undefined && <ErrorNote title="The name was not saved" message={nameError} />}
      {error !== undefined && <ErrorNote title="The checks were not saved" message={error} />}
    </SettingsGroup>
  )
}
