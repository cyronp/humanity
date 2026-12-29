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
import { SecretsDialog } from "@/features/secrets/SecretsDialog"
import { Onboarding } from "@/features/onboarding/Onboarding"
import { useOnboarding } from "@/features/onboarding/state"
import { AddRepositoryDialog } from "@/features/projects/AddRepositoryDialog"
import { ActivityDialog } from "@/features/activity/ActivityDialog"
import { BugReportDialog } from "@/features/bug-report/BugReportDialog"
import { ArenaPreviewDialog } from "@/features/compare/ArenaPreviewDialog"
import { ImportDialog } from "@/features/imports/ImportDialog"
import { ReplayDialog } from "@/features/replay/ReplayDialog"
import { VisualDialog } from "@/features/visual/VisualDialog"
import { FocusMode } from "@/features/focus/FocusMode"
import { BookmarkDialogs } from "@/features/library/BookmarkDialogs"
import { TemplatesDialog } from "@/features/library/TemplatesDialog"
import { DecisionDialog } from "@/features/memory/DecisionDialog"
import { MemoryFilesDialog } from "@/features/memory/MemoryFilesDialog"
import { SaveMemoryDialog } from "@/features/memory/SaveMemoryDialog"
import { MergeSimulatorDialog } from "@/features/merge-simulator/MergeSimulatorDialog"
import { SettingsDialog } from "@/features/settings/SettingsDialog"
import { AppSidebar } from "@/features/sidebar/AppSidebar"
import { ThreadNumberShortcuts } from "@/features/sidebar/ThreadNumberShortcuts"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useStoredWidth } from "@/lib/resize"

const SIDEBAR_DEFAULT_WIDTH = 304
const SIDEBAR_MIN_WIDTH = 256
const SIDEBAR_MAX_WIDTH = 520
const SIDEBAR_MAX_SHARE = 0.4

const MESSAGE_SEARCH: MessageSearch = { Results: MessageResults }

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: () => (
    <main className="p-8 text-2sm text-muted-foreground">
      This page does not exist.{" "}
      <Link to="/" className="text-file-ref underline">
        Back to the start
      </Link>
    </main>
  ),
})

function RootLayout() {
  const onboarding = useOnboarding()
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
            className="right-[calc(1px-0.125rem)]"
          />
        }
      />
      <SidebarInset className="relative min-h-0 overflow-hidden [--background:var(--chat)]">
        <AppHeaderHost>
          <ScrollArea
            className="min-h-0 flex-1"
            viewportClassName="[&>div]:flex! [&>div]:h-full [&>div]:flex-col"
          >
            {onboarding.open ? <Onboarding step={onboarding.step} /> : <Outlet />}
          </ScrollArea>
        </AppHeaderHost>
      </SidebarInset>
      <SettingsDialog />
      <NotificationWatcher />
      <UnreadWatcher />
      <NextThreadShortcut />
      <NewThreadShortcut />
      <ShortcutsCheatsheet />
      <ApprovalInbox />
      <ThreadNumberShortcuts />
      <AddRepositoryDialog />
      <MergeSimulatorDialog />
      <FocusMode />
      <SaveMemoryDialog />
      <DecisionDialog />
      <MemoryFilesDialog />
      <BookmarkDialogs />
      <TemplatesDialog />
      <ActivityDialog />
      <ImportDialog />
      <BugReportDialog />
      <ReplayDialog />
      <VisualDialog />
      <ArenaPreviewDialog />
      <CommandPalette messages={MESSAGE_SEARCH} />
      <SecretsDialog />
    </SidebarProvider>
  )
}
