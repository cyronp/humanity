import { useAtomSet } from "@effect/atom-react"
import type { DiscoveredMcpServer, McpServer } from "@humanity/contracts"
import { Exit } from "effect"
import { Check, ClipboardPaste, KeyRound, Pencil, Plus, X } from "lucide-react"
import { type FormEvent, useId, useState } from "react"
import { Hint } from "@/components/Hint"
import { ErrorNote } from "@/components/ErrorNote"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemFooter, ItemMedia } from "@/components/ui/item"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { keys } from "@/lib/rpc"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { LabeledField } from "@/components/LabeledField"
import {
  importMcpServersAtom,
  removeMcpServerAtom,
  saveMcpServerAtom,
  setMcpServerEnabledAtom,
} from "./atoms.ts"
import {
  blankEntry,
  buildMcpInput,
  draftFromDiscovered,
  draftFromServer,
  EMPTY_DRAFT,
  type EntryDraft,
  type McpDraft,
  type TransportKind,
} from "./mcpForm.ts"
import { McpServerStatus } from "./McpServerStatus.tsx"
import { McpBrandIcon } from "./McpBrandIcon.tsx"
import { describeTransport, mcpMention, TRANSPORT_LABELS } from "./prompt.ts"
import { SETTINGS_HEADING } from "@/features/settings/SettingsResults"
import { FORM, LIST, LIST_ROW, TAG } from "./styles.ts"
import { useAction } from "@/lib/useAction"
import { failureMessage } from "@/lib/errors"

const reactivityKeys = [keys.extensions]

type Editing =
  | {
      readonly kind: "new"
      readonly initial?: McpDraft | undefined
      readonly note?: string | undefined
    }
  | { readonly kind: "edit"; readonly server: McpServer }
  | { readonly kind: "import" }

export function McpServersSettings({
  servers,
  discovered = [],
  repositoryName,
}: {
  readonly servers: ReadonlyArray<McpServer>
  readonly discovered?: ReadonlyArray<DiscoveredMcpServer>
  readonly repositoryName: string | undefined
}) {
  const [editing, setEditing] = useState<Editing>()
  const [quickAddError, setQuickAddError] = useState<string>()
  const { run: quickSave, pending: quickSaving } = useAction(saveMcpServerAtom)
  const own = servers.filter((server) => server.source === "humanity")
  const repository = servers.filter((server) => server.source === "project")
  const ownNames = new Set(own.map((server) => server.name.toLowerCase()))

  const addDiscovered = async (server: DiscoveredMcpServer) => {
    setQuickAddError(undefined)
    const draft = draftFromDiscovered(server)
    if (server.valuesToEnter.length > 0 || ownNames.has(draft.name.toLowerCase())) {
      setEditing({
        kind: "new",
        initial: draft,
        note:
          server.valuesToEnter.length > 0
            ? `Enter the keys again: ${server.valuesToEnter.join(", ")}.`
            : `A server named "${draft.name}" already exists in Humanity. Pick another name.`,
      })
      return
    }
    const built = buildMcpInput(draft)
    if ("error" in built) {
      setEditing({ kind: "new", initial: draft })
      return
    }
    const exit = await quickSave({
      payload: { previousName: null, ...built.ok },
      reactivityKeys,
    })
    if (Exit.isFailure(exit)) {
      setQuickAddError(failureMessage(exit) ?? "Could not add the MCP server.")
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-2sm text-muted-foreground">
          Configured in Humanity and shared with every project and agent.
        </p>
        <Button variant="outline" size="sm" onClick={() => setEditing({ kind: "import" })}>
          <ClipboardPaste />
          Paste JSON
        </Button>
        <Button size="sm" onClick={() => setEditing({ kind: "new" })}>
          <Plus />
          Add server
        </Button>
      </div>

      {editing?.kind === "import" && <ImportServers onDone={() => setEditing(undefined)} />}
      {editing?.kind === "new" && (
        <ServerEditor
          key={`new-${editing.initial?.name ?? ""}`}
          server={undefined}
          initialDraft={editing.initial}
          hintNote={editing.note}
          onDone={() => setEditing(undefined)}
        />
      )}

      {own.length === 0 && editing === undefined ? (
        <p className="py-1 text-2sm text-muted-foreground">
          No MCP servers in Humanity yet. Add one above or import one from your other agents below.
        </p>
      ) : (
        <ul className={LIST}>
          {own.map((server) =>
            editing?.kind === "edit" && editing.server.name === server.name ? (
              <li key={server.name} className="py-2">
                <ServerEditor server={server} onDone={() => setEditing(undefined)} />
              </li>
            ) : (
              <ServerRow
                key={server.name}
                server={server}
                onEdit={() => setEditing({ kind: "edit", server })}
              />
            ),
          )}
        </ul>
      )}

      {repository.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-4">
          <h3 className={SETTINGS_HEADING}>
            From {repositoryName ?? "the repository"}'s{" "}
            <code className="font-mono text-xs">.mcp.json</code>
          </h3>
          {repository.every((server) => !server.enabled) && (
            <p className="text-2sm text-muted-foreground">
              Off until you turn on “Use this repository's agent settings” in Projects.
            </p>
          )}
          <ul className={LIST}>
            {repository.map((server) => (
              <ServerRow key={server.name} server={server} onEdit={undefined} />
            ))}
          </ul>
        </div>
      )}

      {discovered.length > 0 && (
        <div className="flex flex-col gap-2 pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className={SETTINGS_HEADING}>From your other agents' config files</h3>
            <span className="text-xs text-muted-foreground">
              Read-only · Humanity never edits other agents' files
            </span>
          </div>
          {quickAddError !== undefined && (
            <ErrorNote title="Could not add the server" message={quickAddError} />
          )}
          <ul className={LIST}>
            {discovered.map((server, index) => (
              <DiscoveredServerRow
                key={`${server.name}-${index}`}
                server={server}
                alreadyAdded={ownNames.has(server.name.toLowerCase())}
                adding={quickSaving}
                onAdd={() => void addDiscovered(server)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function DiscoveredServerRow({
  server,
  alreadyAdded,
  adding,
  onAdd,
}: {
  readonly server: DiscoveredMcpServer
  readonly alreadyAdded: boolean
  readonly adding: boolean
  readonly onAdd: () => void
}) {
  const needsSecrets = server.valuesToEnter.length > 0
  return (
    <Item asChild className={LIST_ROW}>
      <li>
        <ItemMedia variant="icon" className="rounded-lg border border-border/60 bg-background/70">
          <McpBrandIcon name={server.name} transport={server.transport} />
        </ItemMedia>
        <ItemContent className="min-w-0 gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{server.name}</span>
            <Badge variant="secondary" className={TAG}>
              {TRANSPORT_LABELS[server.transport._tag]}
            </Badge>
            {needsSecrets && (
              <Badge
                variant="outline"
                className="gap-1 px-1.5 text-[11px] font-normal text-muted-foreground"
              >
                <KeyRound className="size-2.5" aria-hidden="true" />
                Needs {server.valuesToEnter.length === 1 ? "secret" : "secrets"}
              </Badge>
            )}
          </span>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {describeTransport(server.transport)}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {server.sources.map((source) => (
              <span
                key={`${source.agent}:${source.file}:${source.project ?? ""}`}
                className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px]"
              >
                <span className="font-medium text-foreground/85">{source.agent}</span>
                <code className="font-mono text-muted-foreground">{source.file}</code>
                {source.disabled && <span className="text-warning">(off)</span>}
              </span>
            ))}
          </span>
        </ItemContent>
        <ItemActions className="gap-1.5">
          {alreadyAdded ? (
            <Badge variant="outline" className="gap-1 text-xs font-normal text-muted-foreground">
              <Check className="size-3 text-emerald-500" />
              In Humanity
            </Badge>
          ) : (
            <Button variant="outline" size="xs" disabled={adding} onClick={onAdd}>
              <Plus className="size-3" />
              Add to Humanity
            </Button>
          )}
        </ItemActions>
      </li>
    </Item>
  )
}

function ServerRow({
  server,
  onEdit,
}: {
  readonly server: McpServer
  readonly onEdit: (() => void) | undefined
}) {
  const { run: setEnabled, error } = useAction(setMcpServerEnabledAtom)
  const remove = useAtomSet(removeMcpServerAtom, { mode: "promiseExit" })
  const switchId = useId()
  const secrets =
    server.transport._tag === "stdio" ? server.transport.env : server.transport.headers

  const toggle = async (enabled: boolean) => {
    await setEnabled({ payload: { name: server.name, enabled }, reactivityKeys })
  }

  return (
    <Item asChild className={LIST_ROW}>
      <li>
        <ItemMedia variant="icon" className="rounded-lg border border-border/60 bg-background/70">
          <McpBrandIcon name={server.name} transport={server.transport} />
        </ItemMedia>
        <ItemContent className="min-w-0 gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{server.name}</span>
            <Badge variant="secondary" className={TAG}>
              {TRANSPORT_LABELS[server.transport._tag]}
            </Badge>
            {!server.enabled && onEdit !== undefined && (
              <span className="text-xs text-muted-foreground">Off: the agent does not get it</span>
            )}
          </span>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {describeTransport(server.transport)}
          </span>
          <span className="text-xs text-muted-foreground">
            Tools: <code className="font-mono">{mcpMention(server.name)}__…</code>
            {secrets.length > 0 &&
              ` · ${server.transport._tag === "stdio" ? "Variables" : "Headers"}: ${secrets.join(", ")}`}
          </span>
          {server.enabled && server.problem !== undefined && (
            <span className="text-xs text-warning">Agents don't get it: {server.problem}</span>
          )}
          {server.enabled && server.problem === undefined && onEdit !== undefined && (
            <McpServerStatus server={server} />
          )}
        </ItemContent>
        {onEdit !== undefined && (
          <ItemActions className="gap-1">
            <Label htmlFor={switchId} className="sr-only">
              Give {server.name} to the agent
            </Label>
            <Switch
              id={switchId}
              checked={server.enabled}
              onCheckedChange={(checked) => void toggle(checked)}
              className="mr-2"
            />
            <Hint label="Edit">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Edit ${server.name}`}
                onClick={onEdit}
              >
                <Pencil />
              </Button>
            </Hint>
            <ConfirmRemove
              label={`Remove ${server.name}`}
              title={`Remove “${server.name}”?`}
              description="Its saved variables and headers are deleted too."
              onConfirm={async () => {
                const exit = await remove({ payload: { name: server.name }, reactivityKeys })
                return failureMessage(exit)
              }}
            />
          </ItemActions>
        )}
        {error !== undefined && (
          <ItemFooter>
            <ErrorNote title="Could not change the server" message={error} />
          </ItemFooter>
        )}
      </li>
    </Item>
  )
}

function ServerEditor({
  server,
  initialDraft,
  hintNote,
  onDone,
}: {
  readonly server: McpServer | undefined
  readonly initialDraft?: McpDraft | undefined
  readonly hintNote?: string | undefined
  readonly onDone: () => void
}) {
  const { run: save, error, setError, pending: saving } = useAction(saveMcpServerAtom)
  const [draft, setDraft] = useState<McpDraft>(() =>
    server !== undefined ? draftFromServer(server) : (initialDraft ?? EMPTY_DRAFT),
  )
  const ids = useId()
  const update = (patch: Partial<McpDraft>) => setDraft((current) => ({ ...current, ...patch }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const built = buildMcpInput(draft)
    if ("error" in built) {
      setError(built.error)
      return
    }
    const exit = await save({
      payload: { previousName: server?.name ?? null, ...built.ok },
      reactivityKeys,
    })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={FORM}
      aria-label={server === undefined ? "New MCP server" : `Edit ${server.name}`}
    >
      {hintNote !== undefined && (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{hintNote}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <LabeledField label="Name" htmlFor={`${ids}-name`}>
          <Input
            id={`${ids}-name`}
            value={draft.name}
            onChange={(event) => update({ name: event.target.value })}
            placeholder="github"
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
        </LabeledField>
        <LabeledField label="Connection" htmlFor={`${ids}-transport`}>
          <Select
            value={draft.transport}
            onValueChange={(value) => update({ transport: value as TransportKind })}
          >
            <SelectTrigger id={`${ids}-transport`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="stdio">Local command (stdio)</SelectItem>
              <SelectItem value="http">Remote, HTTP</SelectItem>
              <SelectItem value="sse">Remote, server-sent events</SelectItem>
            </SelectContent>
          </Select>
        </LabeledField>
      </div>

      {draft.transport === "stdio" ? (
        <>
          <LabeledField label="Command" htmlFor={`${ids}-command`}>
            <Input
              id={`${ids}-command`}
              value={draft.command}
              onChange={(event) => update({ command: event.target.value })}
              placeholder="npx"
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
            />
          </LabeledField>
          <LabeledField label="Arguments" htmlFor={`${ids}-args`} hint="One per line.">
            <Textarea
              id={`${ids}-args`}
              value={draft.args}
              onChange={(event) => update({ args: event.target.value })}
              placeholder={"-y\n@modelcontextprotocol/server-filesystem"}
              className="min-h-20 font-mono text-xs md:text-xs"
              spellCheck={false}
            />
          </LabeledField>
          <Entries
            title="Environment variables"
            namePlaceholder="API_TOKEN"
            entries={draft.env}
            onChange={(env) => update({ env })}
          />
        </>
      ) : (
        <>
          <LabeledField label="URL" htmlFor={`${ids}-url`}>
            <Input
              id={`${ids}-url`}
              value={draft.url}
              onChange={(event) => update({ url: event.target.value })}
              placeholder="https://example.com/mcp"
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
            />
          </LabeledField>
          <Entries
            title="Headers"
            namePlaceholder="Authorization"
            entries={draft.headers}
            onChange={(headers) => update({ headers })}
          />
        </>
      )}

      <p className="text-2sm text-muted-foreground">
        Values like <code className="font-mono">{"${GITHUB_TOKEN}"}</code> are read from the
        daemon's environment.
      </p>
      {error !== undefined && <ErrorNote title="The server was not saved" message={error} />}
      <div className="flex justify-end gap-1">
        <Button type="button" variant="muted" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          {server === undefined ? "Add server" : "Save"}
        </Button>
      </div>
    </form>
  )
}

function Entries({
  title,
  namePlaceholder,
  entries,
  onChange,
}: {
  readonly title: string
  readonly namePlaceholder: string
  readonly entries: ReadonlyArray<EntryDraft>
  readonly onChange: (entries: ReadonlyArray<EntryDraft>) => void
}) {
  const change = (id: number, patch: Partial<EntryDraft>) =>
    onChange(entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)))

  return (
    <FieldSet className="gap-2">
      <FieldLegend variant="label" className="mb-2">
        {title}
      </FieldLegend>
      {entries.map((entry) => (
        <div key={entry.id} className="flex items-center gap-2">
          <Input
            value={entry.name}
            onChange={(event) => change(entry.id, { name: event.target.value, saved: false })}
            placeholder={namePlaceholder}
            aria-label={`${title}: name`}
            className="w-2/5 font-mono text-xs md:text-xs"
            autoComplete="off"
            spellCheck={false}
          />
          <Input
            type="password"
            value={entry.value}
            onChange={(event) => change(entry.id, { value: event.target.value })}
            placeholder={entry.saved ? "Saved. Leave empty to keep it" : "Value"}
            aria-label={`${title}: value of ${entry.name || "the new entry"}`}
            className="min-w-0 flex-1 font-mono text-xs md:text-xs"
            autoComplete="new-password"
          />
          <Hint label="Remove">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${entry.name || "this row"}`}
              onClick={() => onChange(entries.filter((other) => other.id !== entry.id))}
            >
              <X />
            </Button>
          </Hint>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => onChange([...entries, blankEntry()])}
      >
        <Plus />
        Add
      </Button>
    </FieldSet>
  )
}

const IMPORT_EXAMPLE = `{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer \${GITHUB_TOKEN}" }
    }
  }
}`

function ImportServers({ onDone }: { readonly onDone: () => void }) {
  const { run: importServers, error, pending: saving } = useAction(importMcpServersAtom)
  const [json, setJson] = useState("")
  const id = useId()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const exit = await importServers({ payload: { json }, reactivityKeys })
    if (Exit.isSuccess(exit)) onDone()
  }

  return (
    <form onSubmit={(event) => void submit(event)} className={FORM}>
      <LabeledField
        label="Configuration"
        htmlFor={id}
        hint={`The JSON from the server's docs, with "mcpServers" or without.`}
      >
        <Textarea
          id={id}
          value={json}
          onChange={(event) => setJson(event.target.value)}
          placeholder={IMPORT_EXAMPLE}
          className="min-h-44 font-mono text-xs md:text-xs"
          spellCheck={false}
          autoFocus
        />
      </LabeledField>
      {error !== undefined && <ErrorNote title="Nothing was added" message={error} />}
      <div className="flex justify-end gap-1">
        <Button type="button" variant="muted" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving || json.trim() === ""}>
          Add servers
        </Button>
      </div>
    </form>
  )
}
