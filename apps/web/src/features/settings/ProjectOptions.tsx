import { useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_SENSITIVE_PATHS,
  isBranchPrefix,
  isCopiedFilePattern,
  MAX_COPIED_FILES,
  MAX_SENSITIVE_PATTERN_LENGTH,
  MAX_SENSITIVE_PATTERNS,
  MAX_PROJECT_NAME_LENGTH,
  MAX_SETUP_SCRIPT_LENGTH,
  type MergeMethod,
  type Project,
  type ProjectSettings,
  type WorktreeOnEnd,
} from "@humanity/contracts"
import { Fragment, useId, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { openDecisions } from "@/features/decisions/decisions"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { knownPresetsAtom } from "@/features/presets/atoms"
import { renameProjectAtom, setProjectSettingsAtom } from "@/features/projects/atoms"
import { keys } from "@/lib/rpc"
import { CommitInput } from "@/components/CommitInput"
import { ModelDefaultSelect } from "./ModelDefaultSelect.tsx"
import { SettingsGroup, SettingsRow, SettingsRows } from "./SettingsLayout.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { useAction } from "@/lib/useAction"

const ASK = "ask"

const MERGE_METHODS: ReadonlyArray<{ readonly value: MergeMethod; readonly label: string }> = [
  { value: "squash", label: "Squash and merge" },
  { value: "merge", label: "Merge commit" },
  { value: "rebase", label: "Rebase and merge" },
]

const ON_END: ReadonlyArray<{ readonly value: WorktreeOnEnd; readonly label: string }> = [
  { value: "ask", label: "Ask me" },
  { value: "keep", label: "Keep it" },
  { value: "remove", label: "Delete it" },
]

export const useProjectSettings = (project: Project) => {
  const { run: save, error } = useAction(setProjectSettingsAtom)
  const change = async (patch: Partial<ProjectSettings>) => {
    await save({
      payload: { projectId: project.id, settings: { ...project.settings, ...patch } },
      reactivityKeys: [keys.projects],
    })
  }
  return { change, error }
}

export function ProjectName({ project }: { readonly project: Project }) {
  const { run: rename, error } = useAction(renameProjectAtom)
  const labelId = useId()

  const save = async (name: string) => {
    await rename({
      payload: { projectId: project.id, name },
      reactivityKeys: [keys.projects],
    })
  }

  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="flex min-h-8 items-center justify-between gap-6">
        <dt id={labelId} className="shrink-0">
          Name
        </dt>
        <dd>
          <CommitInput
            aria-labelledby={labelId}
            className="w-64"
            maxLength={MAX_PROJECT_NAME_LENGTH}
            value={project.name}
            revertOnEscape
            onCommit={(next) => {
              if (next === "") return false
              if (next !== project.name) void save(next)
            }}
          />
        </dd>
      </div>
      {error !== undefined && <ErrorNote title="The project was not renamed" message={error} />}
    </div>
  )
}

export function ProjectModel({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const labelId = useId()
  return (
    <>
      <SettingsRow
        label="Model for new threads"
        labelId={labelId}
        detail="Comes before your default under Chat"
      >
        <ModelDefaultSelect
          value={project.settings.defaultModel}
          onChange={(defaultModel) => void change({ defaultModel })}
          noneLabel="My default"
          labelledBy={labelId}
        />
      </SettingsRow>
      {error !== undefined && <ErrorNote title="The model was not saved" message={error} />}
    </>
  )
}

const NO_PRESET = "none"

export function ProjectPreset({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const presets = useAtomValue(knownPresetsAtom)
  const labelId = useId()
  const current = presets.find((preset) => preset.id === project.settings.defaultPresetId)
  return (
    <>
      <SettingsRow label="Preset for new threads" labelId={labelId}>
        <Select
          value={current?.id ?? NO_PRESET}
          onValueChange={(value) =>
            void change({ defaultPresetId: value === NO_PRESET ? null : value })
          }
        >
          <SelectTrigger className="w-64" aria-labelledby={labelId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_PRESET}>None</SelectItem>
            {presets.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      {error !== undefined && <ErrorNote title="The preset was not saved" message={error} />}
    </>
  )
}

export function ProjectWorktrees({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const { settings } = project
  const prefixId = useId()
  const scriptId = useId()
  const teardownId = useId()
  const copyId = useId()
  const endId = useId()
  const copied = settings.copyIgnoredFiles.join("\n")
  const [prefixError, setPrefixError] = useState<string>()

  return (
    <SettingsGroup title="Worktrees">
      <SettingsRows>
        <SwitchSetting
          label="Start new threads in a worktree"
          detail="Leaves your checkout alone"
          checked={settings.worktreeForNewThreads}
          onCheckedChange={(worktreeForNewThreads) => void change({ worktreeForNewThreads })}
        />
        <SettingsRow
          label="Branch prefix"
          labelId={prefixId}
          detail={prefixError ?? `As in ${settings.branchPrefix}<id>-<title>`}
        >
          <CommitInput
            aria-labelledby={prefixId}
            aria-invalid={prefixError !== undefined}
            className="w-40 font-mono text-xs"
            value={settings.branchPrefix}
            onCommit={(next) => {
              if (!isBranchPrefix(next)) {
                setPrefixError(
                  "Use letters, numbers, dots, dashes and slashes, up to 40 characters, as in feat/.",
                )
                return
              }
              setPrefixError(undefined)
              if (next !== settings.branchPrefix) void change({ branchPrefix: next })
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="Setup script"
          labelId={scriptId}
          stacked
          detail="Runs as you in each new worktree, one command per line"
        >
          <Textarea
            key={settings.setupScript ?? ""}
            aria-labelledby={scriptId}
            className="font-mono text-xs"
            rows={3}
            maxLength={MAX_SETUP_SCRIPT_LENGTH}
            placeholder={"npm install\ncp ../.env .env"}
            defaultValue={settings.setupScript ?? ""}
            onBlur={(event) => {
              const next = event.currentTarget.value
              const saved = settings.setupScript ?? ""
              if (next.trim() !== saved.trim()) {
                void change({ setupScript: next.trim() === "" ? null : next })
              }
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="Teardown script"
          labelId={teardownId}
          stacked
          detail="Runs in a worktree before it is deleted"
        >
          <Textarea
            key={settings.teardownScript ?? ""}
            aria-labelledby={teardownId}
            className="font-mono text-xs"
            rows={2}
            maxLength={MAX_SETUP_SCRIPT_LENGTH}
            placeholder="docker compose down"
            defaultValue={settings.teardownScript ?? ""}
            onBlur={(event) => {
              const next = event.currentTarget.value
              const saved = settings.teardownScript ?? ""
              if (next.trim() !== saved.trim()) {
                void change({ teardownScript: next.trim() === "" ? null : next })
              }
            }}
          />
          <ScriptVariables />
        </SettingsRow>
        <SettingsRow
          label="Ignored files to copy"
          labelId={copyId}
          stacked
          detail="Copied into each new worktree, one per line. A * matches within the last part of a path"
        >
          <Textarea
            key={copied}
            aria-labelledby={copyId}
            className="font-mono text-xs"
            rows={2}
            placeholder={".env.local\nconfig/*.local.json"}
            defaultValue={copied}
            onBlur={(event) => {
              const next = event.currentTarget.value
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter((line) => line !== "" && isCopiedFilePattern(line))
                .slice(0, MAX_COPIED_FILES)
              if (next.join("\n") !== copied) void change({ copyIgnoredFiles: next })
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="When a thread ends"
          labelId={endId}
          detail="Its branch is kept either way"
        >
          <Select
            value={settings.worktreeOnEnd}
            onValueChange={(value) => void change({ worktreeOnEnd: value as WorktreeOnEnd })}
          >
            <SelectTrigger className="w-40" aria-labelledby={endId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ON_END.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The setting was not saved" message={error} />}
    </SettingsGroup>
  )
}

const SCRIPT_VARIABLES = [
  ["HUMANITY_WORKTREE_PATH", "The worktree's folder"],
  ["HUMANITY_ROOT_PATH", "The project's folder"],
  ["HUMANITY_BRANCH", "The thread's branch"],
  ["HUMANITY_SESSION_ID", "The thread's id"],
  ["HUMANITY_PORT_OFFSET", "Add it to a port, so threads don't clash"],
] as const

function ScriptVariables() {
  return (
    <details className="text-2sm text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        Variables for both scripts
      </summary>
      <dl className="grid gap-x-4 gap-y-1 pt-2 sm:grid-cols-[auto_1fr]">
        {SCRIPT_VARIABLES.map(([name, meaning]) => (
          <Fragment key={name}>
            <dt className="font-mono text-xs leading-5 text-foreground">{name}</dt>
            <dd>{meaning}</dd>
          </Fragment>
        ))}
      </dl>
    </details>
  )
}

export function ProjectTrust({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)

  return (
    <SettingsGroup title="Repository settings">
      <SettingsRows>
        <SwitchSetting
          label="Use this repository's agent settings"
          detail="They can run code without asking. While off, agents won't start in repositories that need them"
          checked={project.settings.trustRepositorySettings}
          onCheckedChange={(trustRepositorySettings) => void change({ trustRepositorySettings })}
        />
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The setting was not saved" message={error} />}
    </SettingsGroup>
  )
}

export function ProjectPullRequests({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const { settings } = project
  const methodId = useId()
  const gitlab = project.gitlab !== null

  return (
    <SettingsGroup title={gitlab ? "Merge requests" : "Pull requests"}>
      <SettingsRows>
        <SettingsRow
          label="Merge method"
          labelId={methodId}
          detail={
            gitlab
              ? "GitLab merges by the project's own method, with or without a squash"
              : "Offered first when you merge"
          }
        >
          <Select
            value={settings.mergeMethod ?? ASK}
            onValueChange={(value) =>
              void change({
                mergeMethod: MERGE_METHODS.find((option) => option.value === value)?.value ?? null,
              })
            }
          >
            <SelectTrigger className="w-48" aria-labelledby={methodId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ASK}>No preference</SelectItem>
              {MERGE_METHODS.filter((option) => !gitlab || option.value !== "rebase").map(
                (option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SwitchSetting
          label="Open as a draft"
          detail="You can still change it each time"
          checked={settings.draftPullRequests}
          onCheckedChange={(draftPullRequests) => void change({ draftPullRequests })}
        />
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The setting was not saved" message={error} />}
    </SettingsGroup>
  )
}

const patternsText = (patterns: ReadonlyArray<string>) => patterns.join("\n")

export const parsePatterns = (text: string): ReadonlyArray<string> =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, MAX_SENSITIVE_PATTERNS)
    .map((line) => line.slice(0, MAX_SENSITIVE_PATTERN_LENGTH))

export function ProjectSensitiveFiles({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const listId = useId()
  const saved = patternsText(project.settings.sensitivePaths)
  const isDefault = saved === patternsText(DEFAULT_SENSITIVE_PATHS)

  return (
    <SettingsGroup title="Sensitive files">
      <SettingsRows>
        <SettingsRow
          label="Ask before touching"
          labelId={listId}
          stacked
          detail="Always asks, even in Auto mode. One pattern per line"
        >
          <Textarea
            key={saved}
            aria-labelledby={listId}
            className="font-mono text-xs"
            rows={6}
            defaultValue={saved}
            onBlur={(event) => {
              const next = parsePatterns(event.currentTarget.value)
              if (patternsText(next) !== saved) void change({ sensitivePaths: next })
            }}
          />
        </SettingsRow>
        <div className="flex flex-wrap items-center justify-end gap-2 py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openDecisions({ projectId: project.id })}
          >
            See this project's decisions
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isDefault}
            onClick={() => void change({ sensitivePaths: DEFAULT_SENSITIVE_PATHS })}
          >
            Restore the defaults
          </Button>
        </div>
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The list was not saved" message={error} />}
    </SettingsGroup>
  )
}
