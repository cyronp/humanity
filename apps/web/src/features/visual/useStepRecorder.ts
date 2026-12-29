import { useCallback, useEffect, useRef, useState } from "react"
import type { TabController } from "@/features/browser/WebviewTab"
import { recordClicks, type Recorded, startRecording } from "./flow.ts"
import { DRAIN_CLICKS_SCRIPT, type RecordedClick, STOP_RECORDING_SCRIPT } from "./scripts.ts"

const EVERY_MS = 300

/** Keeps what the human clicks in a page, across the pages the clicks lead to. */
export const useStepRecorder = (
  control: () => TabController | undefined,
  onDone: (recorded: Recorded) => void,
) => {
  const [recorded, setRecorded] = useState<Recorded>()
  const latest = useRef(recorded)
  const on = recorded !== undefined

  const page = useRef(control)
  useEffect(() => {
    page.current = control
  })

  const drain = useCallback(async () => {
    const shown = page.current()
    if (shown === undefined) return
    const drained = (await shown.execute(DRAIN_CLICKS_SCRIPT).catch(() => undefined)) as
      { readonly clicks: ReadonlyArray<RecordedClick> } | undefined
    if (drained === undefined || latest.current === undefined) return
    if (drained.clicks.length === 0) return
    latest.current = recordClicks(latest.current, drained.clicks)
    setRecorded(latest.current)
  }, [])

  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => void drain(), EVERY_MS)
    return () => clearInterval(timer)
  }, [on, drain])

  return {
    count: recorded === undefined ? undefined : recorded.steps.length,
    start: async (url: string) => {
      latest.current = { steps: startRecording(url), left: 0 }
      setRecorded(latest.current)
      await control()
        ?.execute(DRAIN_CLICKS_SCRIPT)
        .catch(() => undefined)
    },
    stop: async () => {
      await drain()
      const done = latest.current
      latest.current = undefined
      setRecorded(undefined)
      await control()
        ?.execute(STOP_RECORDING_SCRIPT)
        .catch(() => undefined)
      if (done !== undefined) onDone(done)
    },
  }
}
