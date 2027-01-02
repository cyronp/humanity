import { useAtomValue } from "@effect/atom-react"
import type { Preset } from "@humanity/contracts"
import { Plus } from "lucide-react"
import { useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { SettingsFrame, SettingsScroll } from "@/features/settings/SettingsLayout"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { presetChoicesAtom, presetsAtom, removePresetAtom } from "./atoms.ts"
import { PresetCard } from "./PresetCard.tsx"
import { PresetIcon } from "./PresetIcon.tsx"
import { missingFrom, presetContents } from "./presets.ts"

export function PresetSettings() {
  const result = useAtomValue(presetsAtom)
  const [adding, setAdding] = useState(false)
  return (
    <SettingsFrame
      id="settings-presets"
      title="Presets"
      item={
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto rounded-full"
          aria-expanded={adding}
          onClick={() => setAdding(true)}
        >
          <Plus />
          Add
        </Button>
      }
    >
      <SettingsScroll>
        <p className="pb-4 text-2sm text-muted-foreground">
          What a new thread starts with for one kind of work. Pick one under + or with /preset.
        </p>
        {adding && (
          <PresetCard preset={undefined} onDone={() => setAdding(false)} className="mb-4" />
        )}
        <AsyncView result={result} errorTitle="Could not read the presets">
          {(presets) =>
            presets.length === 0 && !adding ? (
              <div className="flex flex-col items-start gap-3 py-6">
                <p className="text-2sm text-muted-foreground">
                  None yet. Add one, or ask an agent to make it for you.
                </p>
                <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                  Create a preset
                </Button>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {presets.map((preset) => (
                  <PresetRow key={preset.id} preset={preset} />
                ))}
              </ul>
            )
          }
        </AsyncView>
      </SettingsScroll>
    </SettingsFrame>
  )
}

function PresetRow({ preset }: { readonly preset: Preset }) {
  const remove = useAction(removePresetAtom)
  const choices = useAtomValue(presetChoicesAtom)
  const [editing, setEditing] = useState(false)
  const missing = missingFrom(preset, choices)
  if (editing) {
    return (
      <li className="py-2.5">
        <PresetCard preset={preset} onDone={() => setEditing(false)} />
      </li>
    )
  }
  return (
    <li className="flex items-start gap-1 py-2.5">
      <PresetIcon
        name={preset.icon}
        className="mt-0.5 mr-2 size-4 shrink-0 text-muted-foreground"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium wrap-anywhere">{preset.name}</p>
        {preset.description !== "" && (
          <p className="text-2sm wrap-anywhere">{preset.description}</p>
        )}
        <p className="text-xs text-muted-foreground">{presetContents(preset)}</p>
        {missing.length > 0 && (
          <p className="text-xs text-warning">Missing: {missing.join(", ")}</p>
        )}
        {remove.error !== undefined && <InlineError>{remove.error}</InlineError>}
      </div>
      <Button
        size="xs"
        variant="ghost"
        aria-label={`Edit “${preset.name}”`}
        onClick={() => setEditing(true)}
      >
        Edit
      </Button>
      <Button
        size="xs"
        variant="ghost"
        aria-label={`Delete “${preset.name}”`}
        disabled={remove.pending}
        onClick={() =>
          void remove.run({ payload: { id: preset.id }, reactivityKeys: [keys.presets] })
        }
      >
        Delete
      </Button>
    </li>
  )
}
