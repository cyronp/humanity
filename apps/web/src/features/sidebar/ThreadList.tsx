import type { ReactNode } from "react"
import type { Session } from "@humanity/contracts"
import { SidebarMenu } from "@/components/ui/sidebar"
import { useRunsOf } from "@/features/compare/useRuns"
import { oneOfEachAgent } from "@/features/providers/ProviderIcon"
import { useUiPreferences } from "@/lib/uiPreferences"
import { ArchiveThreadButton } from "./ArchiveThreadButton.tsx"

export const useMinimalRows = (): boolean => useUiPreferences()[0].threadRows === "minimal"

export function ThreadList({ children }: { readonly children: ReactNode }) {
  return <SidebarMenu className={useMinimalRows() ? "gap-0.5" : "gap-3"}>{children}</SidebarMenu>
}

export function ArchivableThread({
  session,
  children,
}: {
  readonly session: Session
  readonly children: ReactNode
}) {
  const minimal = useMinimalRows()
  const icons = oneOfEachAgent(useRunsOf(session)).length
  return (
    <div className="relative">
      {children}
      <div
        className="absolute opacity-0 transition-opacity group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 pointer-coarse:opacity-100"
        style={
          minimal
            ? { top: "0.25rem", right: "0.375rem" }
            : { bottom: "0.125rem", right: `${0.5 + icons * 1.25}rem` }
        }
      >
        <ArchiveThreadButton session={session} className="bg-sidebar-accent" />
      </div>
    </div>
  )
}
