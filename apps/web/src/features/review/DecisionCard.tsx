import type { ReactNode } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tray, TrayHeader, TrayWell } from "./Tray.tsx"

export function DecisionCard({
  label,
  prompt,
  detail,
  flag,
  pager,
  shelf,
  children,
  footer,
  ...rest
}: {
  readonly label: string
  readonly prompt: string
  readonly detail?: ReactNode
  readonly flag?: ReactNode
  readonly pager?: ReactNode
  readonly shelf?: ReactNode
  readonly children: ReactNode
  readonly footer: ReactNode
  readonly "data-change-id"?: string
  readonly "data-confirmation-id"?: string
}) {
  const header = (
    <TrayHeader title={prompt} detail={detail}>
      {(flag !== undefined || pager !== undefined) && (
        <div className="flex shrink-0 items-center gap-2">
          {flag}
          {pager}
        </div>
      )}
    </TrayHeader>
  )
  return (
    <Tray shelf={shelf}>
      <section role="alertdialog" aria-label={label} className="flex min-w-0 flex-col" {...rest}>
        {header}
        <TrayWell>
          <ScrollArea viewportClassName="max-h-[min(20rem,40svh)]">{children}</ScrollArea>
        </TrayWell>
        {footer}
      </section>
    </Tray>
  )
}
