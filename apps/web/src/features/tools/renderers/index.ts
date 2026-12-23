import type { ToolRenderer } from "../registry.ts"
import { editRenderer, readRenderer } from "./files.tsx"
import {
  genericRenderer,
  mcpRenderer,
  questionRenderer,
  skillRenderer,
  subagentRenderer,
} from "./misc.tsx"
import { patchRenderer } from "./patch.tsx"
import { previewRenderer } from "./preview.tsx"
import { searchRenderer } from "./search.tsx"
import { shellRenderer } from "./shell.tsx"
import { terminalRenderer } from "./terminal.tsx"
import { threadControlRenderer, threadRenderer, threadResultRenderer } from "./thread.tsx"
import { verifyRenderer } from "./verify.tsx"
import { visualRenderer } from "./visual.tsx"

export const toolRenderers: ReadonlyArray<ToolRenderer> = [
  readRenderer,
  editRenderer,
  patchRenderer,
  shellRenderer,
  searchRenderer,
  skillRenderer,
  subagentRenderer,
  questionRenderer,
  threadRenderer,
  threadResultRenderer,
  threadControlRenderer,
  terminalRenderer,
  previewRenderer,
  verifyRenderer,
  visualRenderer,
  mcpRenderer,
  genericRenderer,
]
