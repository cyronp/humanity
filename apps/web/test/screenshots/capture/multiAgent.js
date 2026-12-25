;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    {
      file: "m4-multi-thread-tools.png",
      scenario: "multi-thread-tools",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page.getByText("Listed the threads it opened").click()
      },
    },
    {
      file: "m4-terminal-list-urls.png",
      scenario: "terminal-list-urls",
      act: async () => {
        await page
          .getByRole("button", { name: /^Show the steps/ })
          .first()
          .click()
        await page.waitForTimeout(300)
        const phase = page.getByText(/^(Ran|Running)\b/).first()
        if (await phase.isVisible()) await phase.click()
        await page.waitForTimeout(300)
        await page.getByText("Listed the terminals").click()
      },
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
