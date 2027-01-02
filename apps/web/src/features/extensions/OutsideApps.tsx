import { useAtomValue } from "@effect/atom-react"
import { type AddedOutsideApp, MAX_OUTSIDE_APP_NAME, type OutsideApp } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Plus } from "lucide-react"
import { type FormEvent, useId, useState } from "react"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { CopyCommand } from "@/components/CopyCommand"
import { ErrorNote } from "@/components/ErrorNote"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent } from "@/components/ui/item"
import { SETTINGS_HEADING } from "@/features/settings/SettingsResults"
import { failureMessage } from "@/lib/errors"
import { HumanityClient, keys } from "@/lib/rpc"
import { formatTimeAgo } from "@/lib/elapsed"
import { useAction } from "@/lib/useAction"
import { FORM, LIST, LIST_ROW } from "./styles.ts"

const outsideAppsAtom = HumanityClient.query("App.outsideApps", undefined, {
  reactivityKeys: [keys.outsideApps],
})
const addOutsideAppAtom = HumanityClient.mutation("App.addOutsideApp")
const removeOutsideAppAtom = HumanityClient.mutation("App.removeOutsideApp")

const reactivityKeys = [keys.outsideApps]

export const claudeCommand = ({ url, key }: Pick<AddedOutsideApp, "url" | "key">): string =>
  `claude mcp add --scope user --transport http humanity-threads ${url} --header "Authorization: Bearer ${key}"`

/** Apps outside Humanity that may open threads in it. */
export function OutsideApps() {
  const result = useAtomValue(outsideAppsAtom)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<AddedOutsideApp>()
  const apps = AsyncResult.isSuccess(result) ? result.value : []

  return (
    <section className="flex flex-col gap-2 pt-9">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
          <h3 className={SETTINGS_HEADING}>Other apps</h3>
          <p className="text-2sm text-muted-foreground">
            An app you add here can open threads in any project and read those it opened. They start
            in the project's mode: in Auto mode they don't ask you.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setAdded(undefined)
            setAdding(true)
          }}
        >
          <Plus />
          Add app
        </Button>
      </div>
      {adding && (
        <AddApp
          onDone={(next) => {
            setAdding(false)
            setAdded(next)
          }}
        />
      )}
      {added !== undefined && <AddedApp added={added} onDone={() => setAdded(undefined)} />}
      <ul className={LIST}>
        {apps.map((app) => (
          <AppRow
            key={app.id}
            app={app}
            onRemoved={() => {
              if (added?.app.id === app.id) setAdded(undefined)
            }}
          />
        ))}
      </ul>
    </section>
  )
}

function AddApp({ onDone }: { readonly onDone: (added: AddedOutsideApp | undefined) => void }) {
  const nameId = useId()
  const [name, setName] = useState("")
  const { run, pending, error } = useAction(addOutsideAppAtom)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending || name.trim() === "") return
    const exit = await run({ payload: { name }, reactivityKeys })
    if (Exit.isSuccess(exit)) onDone(exit.value)
  }

  return (
    <form className={FORM} onSubmit={(event) => void submit(event)}>
      <LabeledField label="Name" htmlFor={nameId}>
        <Input
          id={nameId}
          autoFocus
          maxLength={MAX_OUTSIDE_APP_NAME}
          placeholder="Claude Code"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </LabeledField>
      {error !== undefined && <ErrorNote title="It was not added" message={error} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => onDone(undefined)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending || name.trim() === ""}>
          Add
        </Button>
      </div>
    </form>
  )
}

function AddedApp({
  added,
  onDone,
}: {
  readonly added: AddedOutsideApp
  readonly onDone: () => void
}) {
  return (
    <div className={FORM} role="status">
      <p className="text-2sm">Connect {added.app.name} now. The key is not shown again.</p>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">Claude Code, in a terminal</span>
        <CopyCommand command={claudeCommand(added)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">
          Any other app that takes an MCP server
        </span>
        <CopyCommand label="URL" command={added.url} />
        <CopyCommand label="Authorization" command={`Bearer ${added.key}`} />
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}

function AppRow({ app, onRemoved }: { readonly app: OutsideApp; readonly onRemoved: () => void }) {
  const { run } = useAction(removeOutsideAppAtom)
  return (
    <Item asChild className={LIST_ROW}>
      <li>
        <ItemContent className="min-w-0 gap-0.5">
          <span className="truncate font-medium">{app.name}</span>
          <span className="text-xs text-muted-foreground">
            {app.lastUsedAt === null ? "Not used yet" : `Used ${formatTimeAgo(app.lastUsedAt)}`}
          </span>
        </ItemContent>
        <ItemActions>
          <ConfirmRemove
            label={`Remove ${app.name}`}
            title={`Remove ${app.name}?`}
            description="It can no longer reach Humanity. The threads it opened stay."
            onConfirm={async () => {
              const exit = await run({ payload: { id: app.id }, reactivityKeys })
              if (Exit.isFailure(exit)) return failureMessage(exit)
              onRemoved()
              return undefined
            }}
          />
        </ItemActions>
      </li>
    </Item>
  )
}
