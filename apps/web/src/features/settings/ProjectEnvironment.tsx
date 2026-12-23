import { useAtomSet } from "@effect/atom-react"
import {
  type EnvVariable,
  envNameProblem,
  MAX_ENV_VARIABLES,
  type Project,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { projectEnvironmentAtom, setProjectEnvironmentAtom } from "@/features/projects/atoms"
import { describeCause } from "@/lib/errors"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"

interface Row {
  readonly key: number
  readonly name: string
  readonly value: string
}

type Loaded =
  | { readonly projectId: string; readonly rows: ReadonlyArray<Row> }
  | { readonly projectId: string; readonly error: string }

let nextKey = 0
const rowsOf = (variables: ReadonlyArray<EnvVariable>): ReadonlyArray<Row> =>
  variables.map((variable) => ({ key: nextKey++, ...variable }))

const sameRows = (a: ReadonlyArray<Row>, b: ReadonlyArray<Row>) =>
  a.length === b.length &&
  a.every((row, index) => row.name === b[index]?.name && row.value === b[index]?.value)

export function ProjectEnvironment({ project }: { readonly project: Project }) {
  const load = useAtomSet(projectEnvironmentAtom, { mode: "promiseExit" })
  const save = useAtomSet(setProjectEnvironmentAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<Loaded>()
  const [rows, setRows] = useState<ReadonlyArray<Row>>([])
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const projectId = project.id

  useEffect(() => {
    let current = true
    void load({ payload: { projectId } }).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) {
        setLoaded({ projectId, error: describeCause(exit.cause) })
        return
      }
      const next = rowsOf(exit.value.variables)
      setLoaded({ projectId, rows: next })
      setRows(next)
    })
    return () => {
      current = false
    }
  }, [load, projectId])

  const current = loaded?.projectId === projectId ? loaded : undefined
  const saved = current !== undefined && "rows" in current ? current.rows : []
  const filled = rows.filter((row) => row.name.trim() !== "" || row.value !== "")
  const problem = filled
    .map((row) => envNameProblem(row.name.trim()))
    .find((each) => each !== undefined)
  const dirty = !sameRows(filled, saved)

  const update = (key: number, patch: Partial<Row>) =>
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  const submit = async () => {
    setSaving(true)
    setError(undefined)
    const exit = await save({
      payload: {
        projectId,
        environment: {
          variables: filled.map((row) => ({ name: row.name.trim(), value: row.value })),
        },
      },
    })
    setSaving(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    const next = rowsOf(exit.value.variables)
    setLoaded({ projectId, rows: next })
    setRows(next)
  }

  return (
    <SettingsGroup title="Environment">
      <SettingsRows>
        <p className="py-2 text-2sm text-muted-foreground">
          Variables this project's agents, terminals, setup script and checks get, on every
          provider, from the next thread or terminal on. They are kept in a file of their own under
          Humanity's data folder, readable only by you, never in its database.
        </p>
        {current === undefined ? (
          <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
            <Spinner /> Reading the environment…
          </div>
        ) : "error" in current ? (
          <ErrorNote title="The environment could not be read" message={current.error} />
        ) : (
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
                variant="ghost"
                size="sm"
                disabled={rows.length >= MAX_ENV_VARIABLES}
                onClick={() =>
                  setRows((list) => [...list, { key: nextKey++, name: "", value: "" }])
                }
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
          </div>
        )}
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The environment was not saved" message={error} />}
    </SettingsGroup>
  )
}
