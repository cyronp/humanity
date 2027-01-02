import type { PresetIcon as PresetIconName } from "@humanity/contracts"
import { PRESET_ICON } from "./presets.ts"

export function PresetIcon({
  name,
  className,
}: {
  readonly name: PresetIconName
  readonly className?: string
}) {
  const { Icon } = PRESET_ICON[name]
  return <Icon className={className} aria-hidden="true" />
}
