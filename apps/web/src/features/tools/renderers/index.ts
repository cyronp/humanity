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
import { setupRenderer } from "./setup.tsx"
import { shellRenderer } from "./shell.tsx"
import { terminalRenderer } from "./terminal.tsx"
import {
  appToolRenderer,
  threadControlRenderer,
  threadRenderer,
  threadResultRenderer,
} from "./thread.tsx"
import { reviewRenderer } from "./review.tsx"
import { planRenderer, todoRenderer } from "./todo.tsx"
import { verifyRenderer } from "./verify.tsx"
import { toolSearchRenderer } from "./toolSearch.tsx"
import { visualRenderer } from "./visual.tsx"

export const toolRenderers: ReadonlyArray<ToolRenderer> = [
  readRenderer,
  editRenderer,
  patchRenderer,
  shellRenderer,
  searchRenderer,
  skillRenderer,
  toolSearchRenderer,
  subagentRenderer,
  todoRenderer,
  planRenderer,
  questionRenderer,
  threadRenderer,
  threadResultRenderer,
  threadControlRenderer,
  appToolRenderer,
  setupRenderer,
  terminalRenderer,
  previewRenderer,
  verifyRenderer,
  visualRenderer,
  reviewRenderer,
  mcpRenderer,
  genericRenderer,
]
