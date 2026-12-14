import type { Scenario } from "../fixtures.ts"
import { m1DraftPersistence, m1ProtectedPath, m1TerminalPermission } from "./m1.ts"

export const scenarios: Readonly<Record<string, Scenario>> = {
  "m1-protected-path": m1ProtectedPath,
  "m1-terminal-permission": m1TerminalPermission,
  "m1-draft-persistence": m1DraftPersistence,
}
