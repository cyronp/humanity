import { readFileSync } from "node:fs"

declare const __HUMANITY_VERSION__: string | undefined

const versionInSource = (): string => {
  try {
    const { version } = JSON.parse(
      readFileSync(new URL("../../desktop/package.json", import.meta.url), "utf8"),
    ) as { readonly version: string }
    return version
  } catch {
    return "0.0.0"
  }
}

export const APP_VERSION =
  typeof __HUMANITY_VERSION__ === "string" ? __HUMANITY_VERSION__ : versionInSource()
