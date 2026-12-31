import type { SessionStatus } from "@humanity/contracts"

export type StatusTone =
  "active" | "warning" | "success" | "paused" | "destructive" | "merged" | "quiet"

export const STATUS_TONE: Record<SessionStatus, StatusTone | undefined> = {
  running: "active",
  waiting_for_human: "warning",
  idle: "success",
  interrupted: "paused",
  error: "destructive",
  ended: undefined,
}

export const TONE_TEXT: Record<StatusTone, string> = {
  active: "text-foreground",
  warning: "text-warning",
  success: "text-success",
  paused: "text-paused",
  destructive: "text-destructive",
  merged: "text-git-merged",
  quiet: "text-muted-foreground",
}
