;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    {
      file: "m8-workspace-find-replace.png",
      scenario: "workspace-find-replace",
      act: async () => {
        await page
          .getByRole("textbox", { name: /Message/ })
          .first()
          .click()
        await page.keyboard.press("Control+Shift+h")
        await page.waitForTimeout(500)
        await page.getByRole("combobox", { name: "Find a file or text" }).fill("dateRange")
        await page.getByRole("textbox", { name: "Replace with" }).fill("reportRange")
        await page.waitForTimeout(800)
        await page
          .getByRole("button", { name: /RangePicker\.tsx/ })
          .first()
          .hover()
        await page.waitForTimeout(300)
      },
    },
    {
      file: "m8-editor-symbol-and-markdown.png",
      scenario: "editor-symbol-and-markdown",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page.getByRole("treeitem", { name: /^docs$/ }).click()
        await page.waitForTimeout(300)
        await page.getByRole("treeitem", { name: /reports\.md/ }).click()
        await page.waitForTimeout(800)
        await page.getByRole("button", { name: "More for this file" }).click()
        await page.getByRole("menuitemradio", { name: "Source and preview" }).click()
        await page.waitForTimeout(2500)
        await page
          .locator(".cm-line")
          .first()
          .click({ position: { x: 2, y: 4 } })
        await page.keyboard.press("Control+Home")
        await page.keyboard.press("Control+Shift+o")
        await page.waitForTimeout(300)
        await page.keyboard.type("range")
        await page.waitForTimeout(900)
      },
    },
    {
      file: "m8-shortcuts-cheatsheet.png",
      scenario: "shortcuts-cheatsheet",
      theme: "light",
      act: async () => {
        await page
          .locator("main")
          .first()
          .click({ position: { x: 20, y: 300 } })
        await page.keyboard.press("Shift+?")
        await page.waitForTimeout(500)
      },
    },
    {
      file: "m8-shortcuts-cheatsheet-dark.png",
      scenario: "shortcuts-cheatsheet",
      act: async () => {
        await page
          .locator("main")
          .first()
          .click({ position: { x: 20, y: 300 } })
        await page.keyboard.press("Shift+?")
        await page.waitForTimeout(500)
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
      try {
        await shot.act()
      } catch (error) {
        problems.push(`act ${shot.file}: ${error.message}`)
      }
      await page.waitForTimeout(700)
    }
    await page.screenshot({ path: out + shot.file })
    unmocked.push(...(await page.evaluate(() => [...window.__unmockedCalls])))
  }
  return { problems, unmocked: [...new Set(unmocked)] }
}
