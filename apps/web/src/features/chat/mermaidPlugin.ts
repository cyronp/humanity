import type { DiagramPlugin } from "streamdown"

let loading: Promise<DiagramPlugin> | undefined

const load = (): Promise<DiagramPlugin> =>
  (loading ??= import("@streamdown/mermaid").then(({ createMermaidPlugin }) =>
    createMermaidPlugin(),
  ))

export const lazyMermaidPlugin: DiagramPlugin = {
  name: "mermaid",
  type: "diagram",
  language: "mermaid",
  getMermaid(config) {
    let next = config
    return {
      initialize(update) {
        next = update
      },
      async render(id, source) {
        const plugin = await load()
        return plugin.getMermaid(next).render(id, source)
      },
    }
  },
}

export const mermaidTheme = (theme: "light" | "dark") => ({
  config: { theme: theme === "dark" ? "dark" : "neutral" },
})
