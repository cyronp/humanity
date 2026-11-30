import { beforeEach, describe, expect, it, vi } from "vitest"

const rendered = vi.hoisted(() => ({ configs: [] as Array<unknown>, loads: 0 }))

vi.mock("@streamdown/mermaid", () => {
  rendered.loads += 1
  return {
    createMermaidPlugin: () => ({
      name: "mermaid",
      type: "diagram",
      language: "mermaid",
      getMermaid: (config: unknown) => ({
        initialize: () => undefined,
        render: (id: string, source: string) => {
          rendered.configs.push(config)
          return Promise.resolve({ svg: `<svg id="${id}">${source}</svg>` })
        },
      }),
    }),
  }
})

describe("diagrams in the chat", () => {
  beforeEach(() => {
    rendered.configs.length = 0
  })

  it("loads Mermaid only when a diagram is drawn, and draws it in the page's theme", async () => {
    const { lazyMermaidPlugin, mermaidTheme } = await import("@/features/chat/mermaidPlugin")
    const instance = lazyMermaidPlugin.getMermaid(mermaidTheme("dark").config)
    expect(rendered.loads).toBe(0)
    const { svg } = await instance.render("d1", "graph TD; A-->B")
    expect(rendered.loads).toBe(1)
    expect(svg).toBe('<svg id="d1">graph TD; A-->B</svg>')
    expect(rendered.configs).toEqual([{ theme: "dark" }])
    await lazyMermaidPlugin.getMermaid(mermaidTheme("light").config).render("d2", "graph LR; B-->C")
    expect(rendered.loads).toBe(1)
    expect(rendered.configs[1]).toEqual({ theme: "neutral" })
  })
})
