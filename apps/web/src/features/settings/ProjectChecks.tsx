import { useAtomSet } from "@effect/atom-react"
import {
  type CheckSuite,
  checkSuitesOf,
  type DiscoveredCheck,
  isSuiteName,
  MAX_CHECK_SUITES,
  MAX_SUITE_COMMAND_LENGTH,
  type Project,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Plus, Sparkles, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { CommitInput } from "@/components/CommitInput"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { discoverProjectChecksAtom, setProjectSettingsAtom } from "@/features/projects/atoms"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { CheckSetupPicker } from "./CheckSetupPicker.tsx"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { SettingsNote } from "./SettingsResults.tsx"

const SUGGESTED: ReadonlyArray<string> = ["typecheck", "lint", "test", "build", "e2e"]

const nextName = (suites: ReadonlyArray<CheckSuite>) =>
  SUGGESTED.find((name) => !suites.some((suite) => suite.name === name)) ??
  `check-${suites.length + 1}`

export function ProjectChecks({ project }: { readonly project: Project }) {
  const { run: save, error } = useAction(setProjectSettingsAtom)
  const discover = useAtomSet(discoverProjectChecksAtom, { mode: "promiseExit" })
  const [nameError, setNameError] = useState<string>()
  const [discoverError, setDiscoverError] = useState<string>()
  const [discovering, setDiscovering] = useState(false)
  const [discovered, setDiscovered] = useState<{
    readonly projectId: string
    readonly suggestions: ReadonlyArray<DiscoveredCheck>
    readonly version: number
  }>()
  const [dismissedFor, setDismissedFor] = useState<string>()
  const suites = checkSuitesOf(project.settings)

  const hasInitialSuites = suites.length > 0
  useEffect(() => {
    if (hasInitialSuites) return
    let live = true
    void discover({ payload: { projectId: project.id } }).then((exit) => {
      if (!live) return
      if (Exit.isSuccess(exit) && exit.value.suggestions.length > 0) {
        setDiscovered({
          projectId: project.id,
          suggestions: exit.value.suggestions,
          version: 1,
        })
      }
    })
    return () => {
      live = false
    }
  }, [discover, hasInitialSuites, project.id])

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

  const runDiscover = async () => {
    setDiscovering(true)
    setDiscoverError(undefined)
    setDismissedFor(undefined)
    const exit = await discover({ payload: { projectId: project.id } })
    setDiscovering(false)
    if (Exit.isFailure(exit)) {
      setDiscoverError(describeCause(exit.cause))
      return
    }
    setDiscovered((prev) => ({
      projectId: project.id,
      suggestions: exit.value.suggestions,
      version: (prev?.version ?? 0) + 1,
    }))
  }

  const activeDiscovery =
    discovered?.projectId === project.id && dismissedFor !== project.id ? discovered : undefined

  return (
    <SettingsGroup title="Checks">
      <SettingsNote>
        Commands that verify a thread's work. Each runs in its terminal, as you.
      </SettingsNote>
      {activeDiscovery !== undefined && (
        <div className="pt-2">
          <CheckSetupPicker
            key={`${project.id}-${activeDiscovery.version}-${suites.length}`}
            suggestions={activeDiscovery.suggestions}
            existing={suites}
            initialAutoVerify={project.settings.autoVerify || suites.length === 0}
            submitLabel="Save selected checks"
            skipLabel="Dismiss"
            onSave={(merged, autoVerify) => {
              saveSuites(merged, autoVerify)
              setDismissedFor(project.id)
            }}
            onSkip={() => setDismissedFor(project.id)}
          />
        </div>
      )}
      <div className="flex flex-col gap-1.5 py-2" role="list" aria-label="Check suites">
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
              className="font-mono text-xs"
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
              className="font-mono text-xs"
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
        <div className="flex flex-wrap items-center gap-2">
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
          <Button
            variant="outline"
            size="sm"
            disabled={discovering}
            onClick={() => void runDiscover()}
          >
            {discovering ? <Spinner /> : <Sparkles />}
            Discover from package.json
          </Button>
        </div>
      </div>
      <SettingsRows>
        <SwitchSetting
          label="Verify after each turn"
          detail="Runs the checks marked After turns when files changed"
          checked={project.settings.autoVerify}
          disabled={!suites.some((suite) => suite.autoRun)}
          onCheckedChange={(autoVerify) => saveSuites(suites, autoVerify)}
        />
      </SettingsRows>
      {discoverError !== undefined && (
        <ErrorNote title="Could not inspect package scripts" message={discoverError} />
      )}
      {nameError !== undefined && <ErrorNote title="The name was not saved" message={nameError} />}
      {error !== undefined && <ErrorNote title="The checks were not saved" message={error} />}
    </SettingsGroup>
  )
}
