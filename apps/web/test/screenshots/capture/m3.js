async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    {
      file: "m3-project-checks-settings.png",
      scenario: "m3-project-checks-settings",
      act: async () => {
        await page.evaluate(() =>
          document.querySelector('[data-setting="Checks"]')?.scrollIntoView({ block: "start" }),
        )
      },
    },
    {
      file: "m3-checks-bar-and-turn.png",
      scenario: "m3-checks-bar-and-turn",
      viewport: { width: 1920, height: 1080 },
    },
    {
      file: "m3-agent-secret-gate.png",
      scenario: "m3-agent-secret-gate",
      viewport: { width: 1440, height: 1000 },
    },
  ]
  const problems = []
  const unmocked = []
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`))
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`)
  })
  for (const shot of shots) {
    await page.setViewportSize(shot.viewport ?? { width: 1440, height: 900 })
    await page.goto(`${harness}?scenario=${shot.scenario}&theme=${shot.theme ?? "dark"}`)
    await page.waitForSelector("[data-slot=sidebar]")
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(1500)
    if (shot.act !== undefined) {
      await shot.act()
      await page.waitForTimeout(700)
    }
    await page.screenshot({ path: out + shot.file })
    unmocked.push(...(await page.evaluate(() => [...window.__unmockedCalls])))
  }
  return { problems, unmocked: [...new Set(unmocked)] }
}
