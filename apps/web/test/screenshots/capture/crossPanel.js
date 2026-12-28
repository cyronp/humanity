;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    {
      file: "m5-terminal-to-chat-and-files.png",
      scenario: "terminal-to-chat-and-files",
      act: async () => {
        await page.getByText("checks", { exact: true }).first().click()
        await page.waitForTimeout(1200)
        await page.mouse.move(340, 757)
        await page.mouse.down()
        await page.mouse.move(600, 775, { steps: 8 })
        await page.mouse.up()
        await page.waitForTimeout(300)
        await page.mouse.move(420, 519)
        await page.waitForTimeout(400)
      },
    },
    {
      file: "m5-diff-and-toolcard-file-links.png",
      scenario: "diff-and-toolcard-file-links",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page
          .getByRole("button", { name: /^Show the steps/ })
          .first()
          .click()
        await page.waitForTimeout(300)
        for (const phase of [/^Explored\b/, /^Edited\b/]) {
          const found = page.getByText(phase).first()
          if (await found.isVisible()) await found.click()
          await page.waitForTimeout(200)
        }
        await page.locator("code[role=link]").first().hover()
        await page.waitForTimeout(300)
        await page
          .getByTitle(/in Files$/)
          .filter({ hasText: "ReportsPage" })
          .first()
          .hover()
      },
    },
    {
      file: "m5-turn-changes-dialog.png",
      scenario: "diff-and-toolcard-file-links",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page.getByText("2 files", { exact: false }).first().click()
        await page.waitForTimeout(900)
        await page.getByLabel(/^Open src\/reports\/range.ts:5 in Files$/).hover()
      },
    },
    {
      file: "m5-codeblock-run-and-notes.png",
      scenario: "codeblock-run-and-notes",
      act: async () => {
        await page.getByText("Run in terminal").first().hover()
        await page.waitForTimeout(300)
      },
    },
    {
      file: "m5-settings-external-editor.png",
      scenario: "settings-external-editor",
      act: async () => {
        await page.getByText("External editor").first().scrollIntoViewIfNeeded()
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
