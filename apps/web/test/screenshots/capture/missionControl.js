;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const openInbox = async () => {
    await page
      .getByRole("button", { name: /^Needs you/ })
      .first()
      .click()
    await page.getByRole("button", { name: /^Approval inbox/ }).click()
    await page.waitForTimeout(900)
  }
  const shots = [
    {
      file: "m6-approval-inbox-dark.png",
      scenario: "approval-inbox",
      act: async () => {
        await openInbox()
        await page.keyboard.press("j")
        await page.waitForTimeout(500)
      },
    },
    {
      file: "m6-approval-inbox-light.png",
      scenario: "approval-inbox",
      theme: "light",
      act: async () => {
        await openInbox()
        await page.keyboard.press("j")
        await page.keyboard.press("j")
        await page.waitForTimeout(700)
      },
    },
    {
      file: "m6-approval-inbox-allow-all.png",
      scenario: "approval-inbox",
      theme: "light",
      act: async () => {
        await openInbox()
        await page
          .getByRole("button", { name: /^Allow all in thread/ })
          .first()
          .click()
        await page.waitForTimeout(500)
      },
    },
    {
      file: "m6-sidebar-telemetry-and-bulk.png",
      scenario: "sidebar-telemetry-and-bulk",
      act: async () => {
        await page
          .getByRole("link", { name: /Fix flaky date picker test/ })
          .first()
          .click({ modifiers: ["Shift"] })
        await page.waitForTimeout(200)
        await page
          .getByRole("link", { name: /Refactor auth middleware/ })
          .first()
          .click()
        await page.waitForTimeout(200)
        await page
          .getByRole("link", { name: /Document the webhook retry policy/ })
          .first()
          .click()
        await page.waitForTimeout(400)
      },
    },
    {
      file: "m6-file-overlap-radar.png",
      scenario: "file-overlap-radar",
      act: async () => {
        await page
          .getByRole("button", { name: /also changed in/ })
          .first()
          .click()
        await page.waitForTimeout(500)
      },
    },
    {
      file: "m6-split-shelf-layout.png",
      scenario: "split-shelf-layout",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page.getByRole("separator", { name: "Resize the two tools" }).hover()
        await page.waitForTimeout(300)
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
