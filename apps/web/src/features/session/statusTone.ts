import type { SessionStatus } from "@humanity/contracts"

export type StatusTone = "info" | "warning" | "success" | "paused" | "destructive"

export const STATUS_TONE: Record<SessionStatus, StatusTone | undefined> = {
  running: "info",
  waiting_for_human: "warning",
  idle: "success",
  interrupted: "paused",
  error: "destructive",
  ended: undefined,
}

export const TONE_TEXT: Record<StatusTone, string> = {
  info: "text-info",
  warning: "text-warning",
  success: "text-success",
  paused: "text-paused",
  destructive: "text-destructive",
}
