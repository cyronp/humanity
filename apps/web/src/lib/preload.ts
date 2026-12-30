export const preloadWhenIdle = (load: () => Promise<unknown>): void => {
  const start = () => void load().catch(() => undefined)
  if (typeof window === "undefined") return
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(start)
  else window.setTimeout(start, 2_000)
}
