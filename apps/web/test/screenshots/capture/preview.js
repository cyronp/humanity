;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    {
      file: "m2-browser-errors-drawer.png",
      scenario: "browser-errors-drawer",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page.getByRole("button", { name: /errors on this page/ }).click()
        await page.getByRole("button", { name: /TypeError: Cannot read/ }).click()
        await page.getByRole("checkbox", { name: /TypeError/ }).click()
        await page
          .getByRole("checkbox", { name: /GET http:\/\/localhost:5173\/api\/reports\?range/ })
          .click()
      },
    },
    {
      file: "m2-preview-tool-cards.png",
      scenario: "preview-tool-cards",
      viewport: { width: 1440, height: 1280 },
    },
    {
      file: "m2-settings-tools-preview.png",
      scenario: "settings-tools-preview",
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
