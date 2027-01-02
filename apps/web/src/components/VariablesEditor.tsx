import { type EnvVariable, envNameProblem, MAX_ENV_VARIABLES } from "@humanity/contracts"
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"

interface Row {
  readonly key: number
  readonly name: string
  readonly value: string
}

let nextKey = 0
const rowsOf = (variables: ReadonlyArray<EnvVariable>): ReadonlyArray<Row> =>
  variables.map((variable) => ({ key: nextKey++, ...variable }))

const sameRows = (a: ReadonlyArray<Row>, b: ReadonlyArray<Row>) =>
  a.length === b.length &&
  a.every((row, index) => row.name === b[index]?.name && row.value === b[index]?.value)

/** Names and values to edit together; `onSave` says what went wrong, or nothing. */
export function VariablesEditor({
  variables,
  onSave,
}: {
  readonly variables: ReadonlyArray<EnvVariable>
  readonly onSave: (variables: ReadonlyArray<EnvVariable>) => Promise<string | undefined>
}) {
  const [saved, setSaved] = useState(() => rowsOf(variables))
  const [rows, setRows] = useState(saved)
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const filled = rows.filter((row) => row.name.trim() !== "" || row.value !== "")
  const problem = filled
    .map((row) => envNameProblem(row.name.trim()))
    .find((each) => each !== undefined)
  const dirty = !sameRows(filled, saved)

  const update = (key: number, patch: Partial<Row>) =>
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  const submit = async () => {
    setSaving(true)
    const failure = await onSave(filled.map(({ name, value }) => ({ name: name.trim(), value })))
    setSaving(false)
    setError(failure)
    if (failure !== undefined) return
    const next = filled.map((row) => ({ ...row, name: row.name.trim() }))
    setSaved(next)
    setRows(next)
  }

  return (
    <div className="flex flex-col gap-1.5 py-2">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-1.5">
          <Input
            aria-label="Name"
            placeholder="NAME"
            value={row.name}
            onChange={(event) => update(row.key, { name: event.target.value })}
            className="w-2/5 font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
          />
          <Input
            aria-label={`Value of ${row.name || "the variable"}`}
            placeholder="value"
            type={shown.has(row.key) ? "text" : "password"}
            value={row.value}
            onChange={(event) => update(row.key, { value: event.target.value })}
            className="min-w-0 flex-1 font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
          />
          <IconButton
            variant="ghost"
            size="icon-sm"
            label={shown.has(row.key) ? "Hide the value" : "Show the value"}
            onClick={() =>
              setShown((keys) => {
                const next = new Set(keys)
                if (next.has(row.key)) next.delete(row.key)
                else next.add(row.key)
                return next
              })
            }
          >
            {shown.has(row.key) ? <EyeOff /> : <Eye />}
          </IconButton>
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Remove"
            onClick={() => setRows((list) => list.filter((each) => each.key !== row.key))}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          variant="outline"
          size="sm"
          disabled={rows.length >= MAX_ENV_VARIABLES}
          onClick={() => setRows((list) => [...list, { key: nextKey++, name: "", value: "" }])}
        >
          <Plus />
          Add a variable
        </Button>
        <span className="min-w-0 flex-1 text-xs text-destructive">{problem}</span>
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setRows(saved)}>
            Discard
          </Button>
        )}
        <Button
          size="sm"
          disabled={!dirty || saving || problem !== undefined}
          onClick={() => void submit()}
        >
          {saving && <Spinner />}
          Save
        </Button>
      </div>
      {error !== undefined && <ErrorNote title="They were not saved" message={error} />}
    </div>
  )
}
