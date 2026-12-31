import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useConnectionLost, useConnectionNoticeClaimed } from "@/lib/connectionNotice"
import { checkAuth, readToken } from "@/lib/token"
import { Reveal } from "@/components/motion/Reveal"

const TOKEN_CHECK_MS = 5000

export function ConnectionBanner() {
  const lost = useConnectionLost()
  const claimed = useConnectionNoticeClaimed()
  const [rejected, setRejected] = useState(false)
  if (!lost && rejected) setRejected(false)

  useEffect(() => {
    if (!lost) return
    const look = () =>
      void checkAuth(readToken()).then((status) => setRejected(status === "rejected"))
    const timer = window.setInterval(look, TOKEN_CHECK_MS)
    return () => window.clearInterval(timer)
  }, [lost])

  return (
    <Reveal
      open={lost && (!claimed || rejected)}
      enter="fade-in-0 slide-in-from-top-4"
      leave="fade-out-0 slide-out-to-top-2"
      role="status"
      aria-live="polite"
      className="fixed top-[calc(var(--titlebar-height)+--spacing(14))] left-1/2 z-[100] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border bg-popover py-1.5 pr-1.5 pl-3 text-2sm text-popover-foreground shadow-md"
    >
      {rejected ? (
        <>
          <span>Humanity no longer accepts this browser's token.</span>
          <Button size="xs" className="rounded-full" onClick={() => window.location.reload()}>
            Enter a new token
          </Button>
        </>
      ) : (
        <>
          <Spinner aria-hidden="true" className="text-muted-foreground" />
          <span className="pr-1.5">Lost the connection to Humanity. Reconnecting…</span>
        </>
      )}
    </Reveal>
  )
}
