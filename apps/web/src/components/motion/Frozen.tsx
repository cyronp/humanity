import { memo, type ReactNode } from "react"

export const Frozen = memo(
  function Frozen({ children }: { readonly frozen: boolean; readonly children: ReactNode }) {
    return children
  },
  (_, next) => next.frozen,
)
