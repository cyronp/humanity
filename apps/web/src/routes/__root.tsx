import { createRootRoute, Link, Outlet } from "@tanstack/react-router"
import type { CSSProperties } from "react"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { AppHeaderHost } from "@/features/layout/AppHeader"
import { NextThreadShortcut } from "@/features/attention/NextThreadShortcut"
import { NewThreadShortcut } from "@/features/home/NewThreadShortcut"
import { ShortcutsCheatsheet } from "@/features/shortcuts/ShortcutsCheatsheet"
import { ApprovalInbox } from "@/features/review/ApprovalInbox"
import { NotificationWatcher } from "@/features/notifications/NotificationWatcher"
import { UnreadWatcher } from "@/features/sidebar/UnreadWatcher"
import { CommandPalette, type MessageSearch } from "@/features/palette/CommandPalette"
import { MessageResults } from "@/features/palette/MessageResults"
import { UsageDialog } from "@/features/usage/UsageDialog"
import { DecisionsDialog } from "@/features/decisions/DecisionsDialog"
import { SecretsDialog } from "@/features/secrets/SecretsDialog"
import { CompareDialog } from "@/features/compare/CompareDialog"
import { OnboardingDialog } from "@/features/onboarding/OnboardingDialog"
import { AddRepositoryDialog } from "@/features/projects/AddRepositoryDialog"
import { SettingsDialog } from "@/features/settings/SettingsDialog"
import { AppSidebar } from "@/features/sidebar/AppSidebar"
import { ThreadNumberShortcuts } from "@/features/sidebar/ThreadNumberShortcuts"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useStoredWidth } from "@/lib/resize"

const SIDEBAR_DEFAULT_WIDTH = 348
const SIDEBAR_MIN_WIDTH = 290
const SIDEBAR_MAX_WIDTH = 570
const SIDEBAR_MAX_SHARE = 0.4

const MESSAGE_SEARCH: MessageSearch = { Results: MessageResults }

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: () => (
    <main className="p-8 text-sm text-muted-foreground">
      This page does not exist.{" "}
      <Link to="/" className="text-file-ref underline">
        Back to the start
      </Link>
    </main>
  ),
})

function RootLayout() {
  const [sidebarWidth, setSidebarWidth] = useStoredWidth("humanity.sidebarWidth")
  const width = Math.max(SIDEBAR_MIN_WIDTH, sidebarWidth ?? SIDEBAR_DEFAULT_WIDTH)
  return (
    <SidebarProvider
      className="h-svh bg-(--chat) [--background:var(--chat)]"
      style={{ "--sidebar-width": `${width}px` } as CSSProperties}
    >
      <AppSidebar
        resizeHandle={
          <ResizeHandle
            edge="end"
            label="Resize the sidebar"
            value={width}
            min={SIDEBAR_MIN_WIDTH}
            max={() =>
              Math.max(
                SIDEBAR_MIN_WIDTH,
                Math.min(SIDEBAR_MAX_WIDTH, window.innerWidth * SIDEBAR_MAX_SHARE),
              )
            }
            measure={() => width}
            onResize={setSidebarWidth}
            onReset={() => setSidebarWidth(null)}
            className="inset-y-5"
          />
        }
      />
      <SidebarInset className="relative min-h-0 overflow-hidden [--background:var(--chat)]">
        <AppHeaderHost>
          <ScrollArea
            className="min-h-0 flex-1"
            viewportClassName="[&>div]:flex! [&>div]:h-full [&>div]:flex-col"
          >
            <Outlet />
          </ScrollArea>
        </AppHeaderHost>
      </SidebarInset>
      <OnboardingDialog />
      <SettingsDialog />
      <NotificationWatcher />
      <UnreadWatcher />
      <NextThreadShortcut />
      <NewThreadShortcut />
      <ShortcutsCheatsheet />
      <ApprovalInbox />
      <ThreadNumberShortcuts />
      <AddRepositoryDialog />
      <CommandPalette messages={MESSAGE_SEARCH} />
      <UsageDialog />
      <DecisionsDialog />
      <SecretsDialog />
      <CompareDialog />
    </SidebarProvider>
  )
}
