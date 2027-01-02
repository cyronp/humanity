import { isBuiltIn } from "@humanity/contracts"
import { AddedAgents } from "@/features/providers/AddedAgents"
import { ProviderSection } from "@/features/providers/accounts/ProviderSection"
import { PROVIDER_IDS, PROVIDERS } from "@/features/providers/ProviderIcon"
import { HistoryImportSetting } from "./HistoryImportSetting.tsx"
import { selectSettingsItem, useSettings } from "./settings.ts"
import {
  SettingsFrame,
  type SettingsListItem,
  SettingsRows,
  SettingsSplit,
} from "./SettingsLayout.tsx"
import { useResults } from "./SettingsResults.tsx"

const ITEMS: ReadonlyArray<SettingsListItem> = PROVIDER_IDS.map((id) => {
  const { name, Icon } = PROVIDERS[id]
  return { id, label: name, icon: <Icon aria-hidden="true" className="size-7" /> }
})

export function ProvidersSettings() {
  const { items } = useSettings()
  const results = useResults() !== undefined
  const selected = PROVIDER_IDS.find((id) => id === items.providers) ?? "claude-code"

  return (
    <SettingsFrame id="settings-providers" title="Providers">
      {results ? (
        <SettingsRows>
          <HistoryImportSetting />
        </SettingsRows>
      ) : (
        <SettingsSplit
          label="Providers"
          items={ITEMS}
          selected={selected}
          onSelect={(id) => selectSettingsItem("providers", id)}
        >
          {isBuiltIn(selected) ? (
            <ProviderSection
              key={selected}
              provider={selected}
              options={selected === "claude-code" ? <HistoryImportSetting /> : undefined}
            />
          ) : (
            <AddedAgents />
          )}
        </SettingsSplit>
      )}
    </SettingsFrame>
  )
}
