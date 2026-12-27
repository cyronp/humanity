import type { Project, Session } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Inbox, List, Settings, SquarePen } from "lucide-react"
import type { ReactNode } from "react"
import { BrandMark } from "@/components/brand/BrandMark"
import { RailButton, RailCount } from "@/components/RailButton"
import { foldRuns } from "@/features/compare/runs"
import { threadsNeedingYou } from "@/features/attention/nextThread"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { AccountSwitcher } from "@/features/providers/AccountSwitcher"
import { openSettings } from "@/features/settings/settings"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { shortcutLabel } from "@/lib/shortcuts"
import {
  ALL_THREADS,
  NEEDS_YOU,
  projectsNeedingYou,
  samePlace,
  type SidebarPlace,
} from "./sidebarPlace.ts"

export function SidebarRail({
  place,
  open,
  projects,
  sessions,
  onPlace,
  onNavigate,
}: {
  readonly place: SidebarPlace
  readonly open: boolean
  readonly projects: ReadonlyArray<Project>
  readonly sessions: ReadonlyArray<Session>
  readonly onPlace: (place: SidebarPlace) => void
  readonly onNavigate: () => void
}) {
  const navigate = useNavigate()
  const goHome = () => {
    onNavigate()
    void navigate({ to: "/" })
  }
  const telemetry = useAllTelemetry()
  const waiting = threadsNeedingYou(foldRuns(sessions), telemetry).length
  const waitingProjects = projectsNeedingYou(sessions, telemetry)
  const placeButton = (target: SidebarPlace, name: string, label: string, children: ReactNode) => (
    <RailButton
      side="right"
      label={label}
      tooltip={name}
      active={open && samePlace(place, target)}
      onClick={() => onPlace(target)}
    >
      {children}
    </RailButton>
  )
  return (
    <div className="flex w-12 shrink-0 flex-col items-center gap-1 p-2">
      <button
        type="button"
        aria-label="Humanity, home"
        onClick={goHome}
        className="titlebar mb-1 grid size-8 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BrandMark className="h-6 w-auto" />
      </button>
      <RailButton
        side="right"
        label="New thread"
        tooltip={`New thread (${shortcutLabel("thread.new")})`}
        active={false}
        aria-pressed={undefined}
        onClick={goHome}
      >
        <SquarePen />
      </RailButton>
      {placeButton(ALL_THREADS, "All threads", "All threads", <List />)}
      {placeButton(
        NEEDS_YOU,
        "Needs you",
        waiting === 0 ? "Needs you" : `Needs you, ${waiting} waiting`,
        <>
          <Inbox />
          {waiting > 0 && <RailCount count={waiting} />}
        </>,
      )}
      {projects.length > 0 && (
        <>
          <span role="separator" className="my-1 h-px w-5 shrink-0 bg-foreground/15" />
          <div
            role="group"
            aria-label="Projects"
            className="flex min-h-0 flex-col gap-1 overflow-y-auto [scrollbar-width:none]"
          >
            {projects.map((project) => {
              const needs = waitingProjects.has(project.id)
              return (
                <div key={project.id} className="shrink-0">
                  {placeButton(
                    { kind: "project", projectId: project.id },
                    project.name,
                    needs ? `${project.name}, needs you` : project.name,
                    <>
                      <ProjectIcon project={project} />
                      {needs && (
                        <span
                          aria-hidden
                          className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-warning ring-2 ring-(--tray)"
                        />
                      )}
                    </>,
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      <span className="flex-1" />
      <AccountSwitcher onNavigate={onNavigate} />
      <RailButton
        side="right"
        label="Settings"
        active={false}
        aria-pressed={undefined}
        onClick={() => {
          onNavigate()
          openSettings()
        }}
      >
        <Settings />
      </RailButton>
    </div>
  )
}
