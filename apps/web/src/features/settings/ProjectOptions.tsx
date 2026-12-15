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
import { useId, useState } from "react"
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
      <div className="flex min-h-10 items-center justify-between gap-6">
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
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 id={labelId} className="text-sm font-medium">
            Model for new threads
          </h3>
          <p className="max-w-prose text-sm text-muted-foreground">
            Comes before your own default under Chat.
          </p>
        </div>
        <ModelDefaultSelect
          value={project.settings.defaultModel}
          onChange={(defaultModel) => void change({ defaultModel })}
          noneLabel="My default"
          labelledBy={labelId}
        />
      </div>
      {error !== undefined && <ErrorNote title="The model was not saved" message={error} />}
    </section>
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
          detail="Each new thread gets its own worktree and branch, leaving your checkout alone."
          checked={settings.worktreeForNewThreads}
          onCheckedChange={(worktreeForNewThreads) => void change({ worktreeForNewThreads })}
        />
        <SettingsRow
          label="Branch prefix"
          labelId={prefixId}
          detail={
            prefixError ??
            `A worktree's branch is named ${settings.branchPrefix}<id>-<title>. Empty leaves no prefix.`
          }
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
          detail="Runs in a terminal of the thread each time a worktree is set up, one command per line, such as installing dependencies. It runs as you, like a command you typed."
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
          detail="Runs before a worktree is deleted, from inside it, such as stopping a database it started. It gets HUMANITY_WORKTREE_PATH, HUMANITY_ROOT_PATH, HUMANITY_BRANCH, HUMANITY_SESSION_ID and HUMANITY_PORT_OFFSET, like the setup script."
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
        </SettingsRow>
        <SettingsRow
          label="Ignored files to copy"
          labelId={copyId}
          stacked
          detail="Copied from your checkout into each new worktree, one per line, such as .env.local. A * matches within the last part of a path. A file already in the worktree is never replaced."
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
          detail="What happens to its worktree. Its branch is kept either way."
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

export function ProjectTrust({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)

  return (
    <SettingsGroup title="Repository settings">
      <SettingsRows>
        <SwitchSetting
          label="Use this repository's Claude Code settings"
          detail="Its .claude/settings.json can run programs of its own, such as hooks, MCP servers and plugins, before a thread's permissions decide anything. Until you turn this on, a Claude Code thread does not start in a repository whose settings would."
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
              ? "Offered first when you merge. GitLab merges by the project's own method, with or without a squash."
              : "Offered first when you merge."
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
          detail="Checks Draft when you open one. You can still change it each time."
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
          detail="A read, a change or a command that names one of these asks you first, in every mode, Auto mode included. One pattern per line, as in .gitignore: a name matches at any depth, a trailing / matches a folder, and ! leaves a file out."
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
