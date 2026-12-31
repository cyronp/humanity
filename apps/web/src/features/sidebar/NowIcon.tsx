import { NOW } from "./nowLook.ts"
import { ProgressPie } from "./ProgressPie.tsx"
import type { ThreadNow } from "./threadNow.ts"

export function NowIcon({ line }: { readonly line: ThreadNow }) {
  if (line.progress !== undefined) {
    return <ProgressPie {...line.progress} className="size-3.5 shrink-0" aria-hidden />
  }
  const { icon: Icon } = NOW[line.kind]
  return <Icon className="size-3.5 shrink-0" aria-hidden />
}

export const spokenBefore = (line: ThreadNow): string =>
  line.progress === undefined ? "" : "Working, steps done: "
