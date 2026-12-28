import { useAtomValue } from "@effect/atom-react"
import {
  type Project,
  REPO_CONFIG_FILE,
  type RepoConfig,
  type RepoConfigState,
  repoScriptsOf,
} from "@humanity/contracts"
import { cn } from "cn"
import { FileCog, ShieldAlert, ShieldCheck } from "lucide-react"
import { AsyncResult } from "effect/reactivity"
import { ErrorNote } from "@/components/ErrorNote"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { repoConfigAtom, trustRepoConfigAtom } from "@/features/projects/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { SettingsGroup } from "./SettingsLayout.tsx"

const valueText = (value: unknown): string =>
  typeof value === "string"
    ? value
    : typeof value === "boolean"
      ? value
        ? "yes"
        : "no"
      : Array.isArray(value)
        ? value.map((each) => (typeof each === "string" ? each : JSON.stringify(each))).join(", ")
        : value !== null && typeof value === "object"
          ? Object.values(value)
              .filter((each) => typeof each === "string")
              .join(" / ")
          : String(value)

export const repoConfigSummary = (
  config: RepoConfig,
): ReadonlyArray<{ readonly key: string; readonly value: string }> =>
  (
    [
      ["branchPrefix", config.branchPrefix],
      ["copyIgnoredFiles", config.copyIgnoredFiles],
      ["sensitivePaths", config.sensitivePaths],
      ["defaultModel", config.defaultModel],
      ["mergeMethod", config.mergeMethod],
      ["draftPullRequests", config.draftPullRequests],
    ] as const
  )
    .filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0))
    .map(([key, value]) => ({ key, value: valueText(value) }))

export const repoConfigStatus = (
  state: RepoConfigState,
): { readonly label: string; readonly tone: "ok" | "warn" | "none" } =>
  !state.found
    ? { label: "No file", tone: "none" }
    : state.error !== null
      ? { label: "Not valid", tone: "warn" }
      : state.trusted
        ? { label: "Trusted", tone: "ok" }
        : state.changedSinceTrust
          ? { label: "Changed since you trusted it", tone: "warn" }
          : { label: "Not trusted", tone: "warn" }

function Trust({ project, state }: { readonly project: Project; readonly state: RepoConfigState }) {
  const { run, pending, error } = useAction(trustRepoConfigAtom)
  const set = (hash: string | null) =>
    void run({
      payload: { projectId: project.id, hash },
      reactivityKeys: [keys.projects, keys.repoConfig(project.id)],
    })
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {state.trusted ? (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => set(null)}>
            Stop using it
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={pending || state.hash === null || state.error !== null}
            onClick={() => set(state.hash)}
          >
            {pending ? <Spinner /> : <ShieldCheck />}
            {state.changedSinceTrust ? "Trust this version" : "Trust and use it"}
          </Button>
        )}
      </div>
      {error !== undefined && <ErrorNote title="The trust was not changed" message={error} />}
    </div>
  )
}

export function ProjectRepoConfig({ project }: { readonly project: Project }) {
  const result = useAtomValue(repoConfigAtom(project.id))

  if (!AsyncResult.isSuccess(result)) {
    return (
      <SettingsGroup title="Repository config">
        {AsyncResult.isFailure(result) ? (
          <ErrorNote title={`${REPO_CONFIG_FILE} could not be read`} message="Try again later." />
        ) : (
          <p className="flex items-center gap-2 py-2 text-2sm text-muted-foreground">
            <Spinner /> Reading {REPO_CONFIG_FILE}…
          </p>
        )}
      </SettingsGroup>
    )
  }
  const state = result.value
  const status = repoConfigStatus(state)
  const scripts = state.config === null ? [] : repoScriptsOf(state.config)
  const summary = state.config === null ? [] : repoConfigSummary(state.config)

  return (
    <SettingsGroup title="Repository config">
      <div
        className={cn(
          "flex flex-col gap-3 py-2",
          status.tone === "warn" && "bg-warning/8 px-3.5 py-3 smooth-16",
        )}
        aria-label={`${REPO_CONFIG_FILE} review`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <FileCog className="size-4 text-muted-foreground" />
          <span className="font-mono text-xs">{REPO_CONFIG_FILE}</span>
          <Badge
            variant="ghost"
            className={cn(
              "px-0 font-normal text-muted-foreground",
              status.tone === "ok" && "text-success",
              status.tone === "warn" && "text-warning",
            )}
          >
            {status.label}
          </Badge>
        </div>
        {!state.found ? (
          <p className="max-w-prose text-2sm text-muted-foreground">
            Commit a {REPO_CONFIG_FILE} at the repository's root to share its setup and teardown
            scripts, the ignored files to copy into a worktree, checks, a branch prefix and pull
            request defaults with everyone who opens it in Humanity.
          </p>
        ) : state.error !== null ? (
          <ErrorNote title="Nothing from the file is used" message={state.error} />
        ) : (
          <>
            <p className="max-w-prose text-2sm text-muted-foreground">
              {state.changedSinceTrust
                ? "The file changed since you trusted it, so its scripts and settings are not used until you review it again."
                : state.trusted
                  ? "Its scripts run as you, like a command you typed. Your own settings here come first wherever you changed them."
                  : "Its scripts would run as you, like a command you typed. Nothing from it is used until you trust it, except the sensitive files it lists, which always ask."}
            </p>
            {scripts.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  <ShieldAlert className="size-3.5 text-warning" />
                  {scripts.length === 1 ? "A script it runs" : `${scripts.length} scripts it runs`}
                </p>
                {scripts.map((script) => (
                  <div key={script.label} className="flex flex-col gap-1">
                    <span className="font-mono text-xs text-muted-foreground">{script.label}</span>
                    <ScrollArea orientation="horizontal" className="rounded-xl bg-foreground/5">
                      <pre className="px-3 py-2 font-mono text-xs whitespace-pre-wrap">
                        {script.text}
                      </pre>
                    </ScrollArea>
                  </div>
                ))}
              </div>
            )}
            {summary.length > 0 && (
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-xs">
                {summary.map((entry) => (
                  <div key={entry.key} className="contents">
                    <dt className="font-mono text-muted-foreground">{entry.key}</dt>
                    <dd className="truncate font-mono" title={entry.value}>
                      {entry.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <Trust project={project} state={state} />
          </>
        )}
      </div>
    </SettingsGroup>
  )
}
