import { cn } from "cn"
import { type ReactNode, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { DialogState } from "@/lib/dialogState"

/** A dialog of the app. Its last content stays while it fades out. */
export function FeatureDialog<T>({
  state,
  title,
  description,
  className,
  onClose,
  children,
}: {
  readonly state: DialogState<T>
  readonly title: ReactNode
  readonly description: ReactNode
  readonly className?: string
  readonly onClose?: (() => void) | undefined
  readonly children: (value: T, close: () => void) => ReactNode
}) {
  const value = state.use()
  const [held, setHeld] = useState(value)
  if (value !== undefined && value !== held) setHeld(value)
  const close = () => {
    onClose?.()
    state.close()
  }
  return (
    <Dialog open={value !== undefined} onOpenChange={(open) => !open && close()}>
      <DialogContent className={cn("flex max-h-[85vh] flex-col sm:max-w-xl", className)}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {held !== undefined && children(held, close)}
      </DialogContent>
    </Dialog>
  )
}
