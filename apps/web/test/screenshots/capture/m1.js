;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    { file: "m1-protected-path-auto-review.png", scenario: "m1-protected-path" },
    { file: "m1-terminal-permission-card.png", scenario: "m1-terminal-permission" },
    { file: "m1-draft-persistence-indicator.png", scenario: "m1-draft-persistence" },
  ]
  const problems = []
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
      await page.waitForTimeout(600)
    }
    await page.screenshot({ path: out + shot.file })
  }
  const unmocked = await page.evaluate(() => [...window.__unmockedCalls])
  return { problems, unmocked }
}
