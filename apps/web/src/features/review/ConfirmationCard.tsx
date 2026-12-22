import {
  isTerminalCommandTool,
  type PendingConfirmation,
  parseMcpToolName,
  type ProjectId,
  PREVIEW_NAVIGATE_TOOL,
  RUN_CHECKS_TOOL,
  type SecretFinding,
  SHELL_TOOL,
  suggestedRule,
  TERMINAL_CLOSE_TOOL,
  TERMINAL_OPEN_TOOL,
  TERMINAL_RESTART_TOOL,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Globe, ListChecks, ShieldAlert, SquareTerminal } from "lucide-react"
import { memo, type ReactNode } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Badge } from "@/components/ui/badge"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@/components/ui/code-block"
import { decideConfirmationAtom } from "@/features/session/atoms"
import { addPermissionRuleAtom } from "@/features/projects/atoms"
import { keys } from "@/lib/rpc"
import { JsonBlock } from "@/features/tools/renderers/common"
import { DecisionActions, type Guard, type Verdict } from "./DecisionActions.tsx"
import { DecisionCard, type DecisionLayout } from "./DecisionCard.tsx"
import { AsksAlwaysFlag, SecretsFlag } from "./RequestFlag.tsx"
import { useDecisionShortcuts } from "./decisionShortcuts.ts"
import { useAction } from "@/lib/useAction"

const asRecord = (input: unknown): Record<string, unknown> =>
  input !== null && typeof input === "object" ? (input as Record<string, unknown>) : {}

function CallPreview({ confirmation }: { readonly confirmation: PendingConfirmation }) {
  const input = asRecord(confirmation.input)
  const command = input["command"]
  const url = input["url"]
  if (confirmation.toolName === PREVIEW_NAVIGATE_TOOL && typeof url === "string") {
    return (
      <CodeBlock size="sm" className="bg-muted">
        <CodeBlockActions>
          <CodeBlockCopyButton value={url} />
        </CodeBlockActions>
        <CodeBlockContent wrap className="break-all">
          {url}
        </CodeBlockContent>
      </CodeBlock>
    )
  }
  if (typeof command === "string") {
    return (
      <div className="flex flex-col gap-1">
        <CodeBlock size="sm" className="bg-muted">
          <CodeBlockActions>
            <CodeBlockCopyButton value={command} />
          </CodeBlockActions>
          <CodeBlockContent wrap className="break-all">
            <span>
              <span className="text-muted-foreground select-none">$ </span>
              {command}
            </span>
          </CodeBlockContent>
        </CodeBlock>
      </div>
    )
  }
  return <JsonBlock value={confirmation.input} className="max-h-48" />
}

const terminalAction = (name: string) =>
  name === TERMINAL_OPEN_TOOL
    ? "open"
    : name === TERMINAL_CLOSE_TOOL
      ? "close"
      : name === TERMINAL_RESTART_TOOL
        ? "restart"
        : "send"

function ToolName({ name, input }: { readonly name: string; readonly input: unknown }) {
  if (isTerminalCommandTool(name)) {
    const terminal = asRecord(input)["terminal"]
    return (
      <span className="flex min-w-0 items-center gap-1" title={name}>
        <Badge variant="outline" className="h-4 gap-0.5 px-1 text-xs">
          <SquareTerminal className="size-2.5" />
          Terminal
        </Badge>
        <span className="truncate font-mono">
          {terminalAction(name)}
          {typeof terminal === "string" && (
            <span className="text-muted-foreground"> {terminal}</span>
          )}
        </span>
      </span>
    )
  }
  if (name === RUN_CHECKS_TOOL) {
    return (
      <span className="flex min-w-0 items-center gap-1" title={name}>
        <Badge variant="outline" className="h-4 gap-0.5 px-1 text-xs">
          <ListChecks className="size-2.5" />
          Checks
        </Badge>
        <span className="truncate font-mono">run</span>
      </span>
    )
  }
  if (name === PREVIEW_NAVIGATE_TOOL) {
    return (
      <span className="flex min-w-0 items-center gap-1" title={name}>
        <Badge variant="outline" className="h-4 gap-0.5 px-1 text-xs">
          <Globe className="size-2.5" />
          Browser
        </Badge>
        <span className="truncate font-mono">open</span>
      </span>
    )
  }
  const mcp = parseMcpToolName(name)
  if (mcp === undefined) return <span className="font-mono">{name}</span>
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Badge variant="outline" className="h-4 px-1 text-xs">
        MCP
      </Badge>
      <span className="truncate font-mono">
        {mcp.server}
        <span className="text-muted-foreground/60"> / </span>
        {mcp.tool}
      </span>
    </span>
  )
}

function SecretFindings({ findings }: { readonly findings: ReadonlyArray<SecretFinding> }) {
  return (
    <ul aria-label="Possible secrets" className="flex flex-col divide-y rounded-lg border text-xs">
      {findings.map((finding, index) => (
        <li
          key={`${finding.file}:${finding.line ?? ""}:${index}`}
          className="flex items-center gap-3 px-3 py-1.5"
        >
          <span className="truncate font-mono">
            {finding.file}
            {finding.line === null ? "" : `:${finding.line}`}
          </span>
          <span className="shrink-0 text-muted-foreground">{finding.kind}</span>
          {finding.excerpt !== "" && (
            <span className="ml-auto shrink-0 font-mono text-muted-foreground">
              {finding.excerpt}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

const commandOf = (input: unknown): string | undefined => {
  const command = asRecord(input)["command"]
  return typeof command === "string" ? command : undefined
}

const gitVerb = (command: string | undefined): "push" | "commit" | undefined =>
  command === undefined
    ? undefined
    : /\bgit\s+push\b/.test(command)
      ? "push"
      : /\bgit\s+commit\b/.test(command)
        ? "commit"
        : undefined

const promptFor = (confirmation: PendingConfirmation, secrets: boolean): string => {
  const command = commandOf(confirmation.input)
  const verb = secrets ? gitVerb(command) : undefined
  if (verb !== undefined) return `Allow this ${verb}?`
  if (confirmation.toolName === PREVIEW_NAVIGATE_TOOL) return "Allow opening this page?"
  if (confirmation.toolName === RUN_CHECKS_TOOL) return "Allow running the checks?"
  return command === undefined ? "Allow this call?" : "Allow this command?"
}

const anywayLabel = (confirmation: PendingConfirmation): string => {
  const verb = gitVerb(commandOf(confirmation.input))
  return verb === "push" ? "Push anyway" : verb === "commit" ? "Commit anyway" : "Allow anyway"
}

export const ConfirmationCard = memo(function ConfirmationCard({
  confirmation,
  sensitivePath,
  shortcuts = false,
  projectId,
  layout = "docked",
  pager,
}: {
  readonly confirmation: PendingConfirmation
  readonly sensitivePath?: string | undefined
  readonly shortcuts?: boolean
  readonly projectId?: ProjectId | undefined
  readonly layout?: DecisionLayout
  readonly pager?: ReactNode
}) {
  const { run: decide, error, pending } = useAction(decideConfirmationAtom)
  const addRule = useAction(addPermissionRuleAtom)
  const rule =
    projectId === undefined ||
    sensitivePath !== undefined ||
    (confirmation.secrets?.length ?? 0) > 0
      ? undefined
      : suggestedRule(confirmation.toolName, confirmation.input)
  const allowMatching = async () => {
    if (projectId === undefined || rule === undefined || pending || addRule.pending) return
    const added = await addRule.run({
      payload: { projectId, rule },
      reactivityKeys: [keys.projects],
    })
    if (Exit.isSuccess(added)) await submit({ decision: "allow" })
  }
  useDecisionShortcuts(shortcuts ? `[data-confirmation-id="${confirmation.id}"]` : undefined)

  const submit = async (verdict: Verdict) => {
    if (pending) return
    await decide({ payload: { confirmationId: confirmation.id, ...verdict } })
  }

  const input = asRecord(confirmation.input)
  const description = typeof input["description"] === "string" ? input["description"].trim() : ""
  const secrets = confirmation.secrets ?? []
  const carriesSecrets = secrets.length > 0
  const guard: Guard | undefined = carriesSecrets
    ? "secret"
    : sensitivePath !== undefined
      ? "always-asks"
      : undefined

  return (
    <DecisionCard
      label={`The agent wants to run ${confirmation.toolName}`}
      data-confirmation-id={confirmation.id}
      layout={layout}
      danger={carriesSecrets}
      prompt={promptFor(confirmation, carriesSecrets)}
      kind={
        confirmation.toolName === SHELL_TOOL ? undefined : (
          <ToolName name={confirmation.toolName} input={confirmation.input} />
        )
      }
      flag={
        carriesSecrets ? (
          <SecretsFlag count={secrets.length} />
        ) : sensitivePath !== undefined ? (
          <AsksAlwaysFlag icon={ShieldAlert}>
            Names <span className="font-mono">{sensitivePath}</span>
          </AsksAlwaysFlag>
        ) : undefined
      }
      pager={pager}
      title={description === "" ? undefined : <p className="text-sm font-medium">{description}</p>}
      footer={
        <>
          <DecisionActions
            toolName={confirmation.toolName}
            pending={pending}
            onDecide={(verdict) => void submit(verdict)}
            shortcuts={shortcuts}
            rulePattern={rule?.pattern}
            onAllowMatching={rule === undefined ? undefined : () => void allowMatching()}
            guard={guard}
            allowLabel={carriesSecrets ? anywayLabel(confirmation) : undefined}
          />
          {error !== undefined && <ErrorNote title="The decision was not sent" message={error} />}
          {addRule.error !== undefined && (
            <ErrorNote title="The rule was not added" message={addRule.error} />
          )}
        </>
      }
    >
      <div className="flex flex-col gap-2 px-4 pb-3">
        <CallPreview confirmation={confirmation} />
        {carriesSecrets && <SecretFindings findings={secrets} />}
      </div>
    </DecisionCard>
  )
})
