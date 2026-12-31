import { cn } from "cn"
import { type ReactNode, useState } from "react"
import { Frozen } from "./Frozen.tsx"

export function Swap({
  id,
  text = false,
  end = false,
  className,
  children,
}: {
  readonly id: string
  readonly text?: boolean
  readonly end?: boolean
  readonly className?: string
  readonly children: ReactNode
}) {
  const [shown, setShown] = useState<{ id: string; from?: string; moved: boolean }>({
    id,
    moved: false,
  })
  if (shown.id !== id) setShown({ id, from: shown.id, moved: true })
  const from = shown.from === id ? undefined : shown.from
  return (
    <span
      className={cn(
        text ? "relative block min-w-0" : "relative inline-flex shrink-0 items-center",
        className,
      )}
    >
      {from !== undefined && (
        <span
          key={from}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 animate-out duration-150 ease-out fill-mode-forwards fade-out-0",
            text ? "truncate" : "inline-flex items-center justify-center zoom-out-50",
            end && "left-auto",
          )}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) {
              setShown((now) => (now.from === undefined ? now : { id: now.id, moved: now.moved }))
            }
          }}
        >
          <Frozen frozen>{children}</Frozen>
        </span>
      )}
      <span
        key={id}
        className={cn(
          text ? "block min-w-0" : "inline-flex items-center justify-center",
          shown.moved && "animate-in duration-150 ease-out fade-in-0",
          shown.moved && !text && "zoom-in-50",
        )}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) {
            setShown((now) => (now.moved ? { id: now.id, moved: false } : now))
          }
        }}
      >
        <Frozen frozen={false}>{children}</Frozen>
      </span>
    </span>
  )
}
