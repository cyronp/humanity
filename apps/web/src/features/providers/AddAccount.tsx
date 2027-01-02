import type { BuiltInProvider } from "@humanity/contracts"
import { Plus } from "lucide-react"
import { type FormEvent, type ReactNode, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { PROVIDERS } from "./ProviderIcon.tsx"

const FOLDERS: Record<BuiltInProvider, { readonly variable: string; readonly example: string }> = {
  "claude-code": { variable: "CLAUDE_CONFIG_DIR", example: "~/.claude-personal" },
  codex: { variable: "CODEX_HOME", example: "~/.codex-work" },
  kiro: { variable: "KIRO_HOME", example: "~/.kiro-work" },
  antigravity: { variable: "GEMINI_HOME", example: "~/.gemini-work" },
}

type Source = "new" | "folder"

export function AddAccount({
  provider,
  onAdd,
}: {
  readonly provider: BuiltInProvider
  readonly onAdd: (name: string, configDir?: string) => Promise<string | undefined>
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus />
          Add account
        </Button>
      </DialogTrigger>
      <DialogContent>
        <AddAccountForm provider={provider} onAdd={onAdd} onAdded={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

export function AddAccountForm({
  provider,
  onAdd,
  onAdded,
  picker,
}: {
  readonly provider: BuiltInProvider
  readonly onAdd: (name: string, configDir?: string) => Promise<string | undefined>
  readonly onAdded: () => void
  readonly picker?: ReactNode
}) {
  const { name: providerName, Icon } = PROVIDERS[provider]
  const { variable, example } = FOLDERS[provider]
  const nameId = useId()
  const folderId = useId()
  const [source, setSource] = useState<Source>("new")
  const [name, setName] = useState("")
  const [folder, setFolder] = useState("")
  const [error, setError] = useState<string>()
  const [adding, setAdding] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setAdding(true)
    const failure = await onAdd(name, source === "folder" ? folder : undefined)
    setAdding(false)
    setError(failure)
    if (failure === undefined) onAdded()
  }

  const incomplete = name.trim() === "" || (source === "folder" && folder.trim() === "")

  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Icon className="size-4" aria-hidden="true" />
          Add a {providerName} account
        </DialogTitle>
        <DialogDescription>
          {source === "new"
            ? "You sign in to it in the next step."
            : `Use a ${providerName} folder that is already signed in.`}
        </DialogDescription>
      </DialogHeader>
      <div className="well settings-fields flex flex-col gap-4 p-3.5 smooth-16">
        {picker}
        <ToggleGroup
          type="single"
          aria-label="Kind of account"
          className="w-full"
          value={source}
          onValueChange={(value) => {
            if (value === "") return
            setSource(value === "folder" ? "folder" : "new")
            setError(undefined)
          }}
        >
          <ToggleGroupItem value="new" className="flex-1">
            New login
          </ToggleGroupItem>
          <ToggleGroupItem value="folder" className="flex-1">
            Existing folder
          </ToggleGroupItem>
        </ToggleGroup>
        <Field className="gap-1.5">
          <FieldLabel className="text-xs text-muted-foreground" htmlFor={nameId}>
            Name
          </FieldLabel>
          <Input
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={source === "new" ? "Work" : "Personal"}
            maxLength={60}
            autoComplete="off"
            autoFocus
          />
        </Field>
        {source === "folder" && (
          <Field className="gap-1.5">
            <FieldLabel className="text-xs text-muted-foreground" htmlFor={folderId}>
              {providerName} folder
            </FieldLabel>
            <Input
              id={folderId}
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder={example}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
            />
            <FieldDescription className="text-xs">
              What you would set <code>{variable}</code> to.
            </FieldDescription>
          </Field>
        )}
        {error !== undefined && (
          <p role="alert" className="text-2sm whitespace-pre-wrap text-destructive">
            Could not add the account. {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="muted">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={adding || incomplete}>
          Add account
        </Button>
      </DialogFooter>
    </form>
  )
}
