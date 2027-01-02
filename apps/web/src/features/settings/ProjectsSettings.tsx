import { ProjectChecks } from "./ProjectChecks.tsx"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Project } from "@humanity/contracts"
import { useNavigate, useParams } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronsUpDown, FolderOpen, Plus } from "lucide-react"
import type { ReactNode } from "react"
import { Hint } from "@/components/Hint"
import { AsyncView } from "@/components/AsyncView"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ProjectPermissions } from "@/features/policy/ProjectPermissions"
import { openAddRepository } from "@/features/projects/addRepository"
import { projectsAtom, removeProjectAtom } from "@/features/projects/atoms"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { openWorkFolderAtom } from "@/features/system/atoms"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import {
  ProjectModel,
  ProjectPreset,
  ProjectName,
  ProjectPullRequests,
  ProjectSensitiveFiles,
  ProjectTrust,
  ProjectWorktrees,
} from "./ProjectOptions.tsx"
import { ProjectMcpServers } from "./ProjectMcpServers.tsx"
import { ProjectSkills } from "./ProjectSkills.tsx"
import { ProjectEnvironment } from "./ProjectEnvironment.tsx"
import { ProjectRules, ProjectSpendCaps } from "./ProjectGuardrails.tsx"
import { ProjectRepoConfig } from "./ProjectRepoConfig.tsx"
import { closeSettings, selectSettingsItem, useSettings } from "./settings.ts"
import {
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"

export function ProjectsSettings() {
  const projects = useAtomValue(projectsAtom)
  const { projectId: openProjectId } = useParams({ strict: false })
  const { items } = useSettings()

  const addRepository = () => {
    closeSettings()
    openAddRepository()
  }

  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const project =
    list.find((candidate) => candidate.id === items.projects) ??
    list.find((candidate) => candidate.id === openProjectId) ??
    list[0]

  return (
    <SettingsFrame
      id="settings-projects"
      title="Projects"
      resultsTitle={project?.name}
      item={
        project === undefined ? undefined : (
          <ProjectMenu projects={list} project={project} onAdd={addRepository} />
        )
      }
    >
      <SettingsPane>
        {project !== undefined ? (
          <ProjectDetail key={project.id} project={project} />
        ) : (
          <AsyncView result={projects} errorTitle="Could not load projects">
            {() => (
              <div className="flex items-center justify-between gap-3 text-2sm text-muted-foreground">
                No projects yet.
                <Button variant="outline" size="sm" onClick={addRepository}>
                  <Plus />
                  Add repository
                </Button>
              </div>
            )}
          </AsyncView>
        )}
      </SettingsPane>
    </SettingsFrame>
  )
}

function ProjectMenu({
  projects,
  project,
  onAdd,
}: {
  readonly projects: ReadonlyArray<Project>
  readonly project: Project
  readonly onAdd: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 gap-2 px-2"
          aria-label={`Project: ${project.name}`}
        >
          <ProjectIcon project={project} className="size-4" />
          <span className="truncate">{project.name}</span>
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {projects.map((candidate) => (
          <DropdownMenuItem
            key={candidate.id}
            onSelect={() => selectSettingsItem("projects", candidate.id)}
          >
            <ProjectIcon project={candidate} className="size-4" />
            <span className="truncate">{candidate.name}</span>
            {candidate.id === project.id && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onAdd}>
          <Plus />
          Add repository
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ProjectDetail({ project }: { readonly project: Project }) {
  return (
    <div className="flex flex-col">
      <SettingsRows>
        <dl className="divide-y divide-border/60 text-2sm">
          <ProjectName project={project} />
          <Row label="Folder">
            <span className="flex items-center gap-2">
              <code className="min-w-0 font-mono text-xs break-all">{project.localPath}</code>
              <OpenProjectFolder project={project} />
            </span>
          </Row>
          {project.githubFullName !== null && (
            <Row label="GitHub">
              <a
                href={`https://github.com/${project.githubFullName}`}
                target="_blank"
                rel="noreferrer"
                className="text-file-ref underline-offset-4 hover:underline"
              >
                {project.githubFullName}
              </a>
            </Row>
          )}
          {project.gitlab !== null && (
            <Row label="GitLab">
              <a
                href={`https://${project.gitlab.host}/${project.gitlab.fullPath}`}
                target="_blank"
                rel="noreferrer"
                className="text-file-ref underline-offset-4 hover:underline"
              >
                {project.gitlab.fullPath}
              </a>
            </Row>
          )}
          <Row label="Default branch">
            <code className="font-mono text-xs">{project.defaultBranch}</code>
          </Row>
        </dl>
        <ProjectPermissions project={project} />
        <ProjectModel project={project} />
        <ProjectPreset project={project} />
      </SettingsRows>
      <ProjectTrust project={project} />
      <ProjectMcpServers project={project} />
      <ProjectSkills project={project} />
      <ProjectRepoConfig project={project} />
      <ProjectRules project={project} />
      <ProjectSpendCaps project={project} />
      <ProjectChecks project={project} />
      <ProjectSensitiveFiles project={project} />
      <ProjectEnvironment project={project} />
      <ProjectWorktrees project={project} />
      <ProjectPullRequests project={project} />
      <SettingsGroup>
        <SettingsRow
          label="Remove this project"
          detail="Deletes its threads. The repository is not touched"
        >
          <RemoveProject project={project} />
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 py-2">
      <dt className="shrink-0">{label}</dt>
      <dd className="flex min-w-0 justify-end text-right">{children}</dd>
    </div>
  )
}

function RemoveProject({ project }: { readonly project: Project }) {
  const remove = useAtomSet(removeProjectAtom, { mode: "promiseExit" })
  const navigate = useNavigate()
  const { projectId: openProjectId } = useParams({ strict: false })

  const confirm = async () => {
    const exit = await remove({
      payload: { projectId: project.id },
      reactivityKeys: [keys.projects],
    })
    if (Exit.isFailure(exit)) return describeCause(exit.cause)
    if (openProjectId === project.id) void navigate({ to: "/" })
    return undefined
  }

  return (
    <ConfirmRemove
      label="Remove project"
      trigger={
        <Button variant="destructive" size="sm">
          Remove project
        </Button>
      }
      title={`Remove “${project.name}”?`}
      description={
        <>
          Its threads and the worktrees Humanity made for them are deleted. The repository at{" "}
          <code className="break-all">{project.localPath}</code> is not touched.
        </>
      }
      errorTitle="Could not remove the project"
      confirmLabel="Remove project"
      onConfirm={confirm}
    />
  )
}

function OpenProjectFolder({ project }: { readonly project: Project }) {
  const open = useAtomSet(openWorkFolderAtom, { mode: "promiseExit" })
  return (
    <Hint label="Open folder in file manager">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Open folder in file manager"
        onClick={() => void open({ payload: { sessionId: null, projectId: project.id } })}
      >
        <FolderOpen />
      </Button>
    </Hint>
  )
}
