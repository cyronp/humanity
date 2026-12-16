;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const shots = [
    {
      file: "m7-composer-slash-menu.png",
      scenario: "composer-slash-menu",
      act: async () => {
        const box = page.getByRole("textbox", { name: /Message/ }).first()
        await box.click()
        await page.keyboard.type("/re")
        await page.waitForTimeout(300)
        await page.keyboard.press("ArrowDown")
        await page.waitForTimeout(400)
      },
    },
    {
      file: "m7-split-diff-and-triage.png",
      scenario: "split-diff-and-triage",
      theme: "light",
      viewport: { width: 1920, height: 1080 },
      act: async () => {
        await page.getByRole("button", { name: "Expand all files" }).click()
        await page.waitForTimeout(500)
        await page.getByRole("button", { name: "Collapse all files" }).hover()
        await page.waitForTimeout(200)
        await page.locator("[data-diff-anchor=file]").first().focus()
        await page.keyboard.press("j")
        await page.waitForTimeout(300)
        await page
          .getByRole("button", { name: /^Discard the changes to/ })
          .first()
          .hover()
        await page.waitForTimeout(300)
      },
    },
    {
      file: "m7-commits-diff-and-pr-review.png",
      scenario: "commits-diff-and-pr-review",
      act: async () => {
        await page.getByRole("button", { name: /fix: answer 401 for an expired session/ }).click()
        await page.waitForTimeout(600)
        await page
          .getByRole("button", { name: /src\/auth\/requireAuth\.ts/ })
          .first()
          .click()
        await page.waitForTimeout(400)
      },
    },
    {
      file: "m7-pr-review-verdict.png",
      scenario: "pr-review-verdict",
      act: async () => {
        await page.getByRole("button", { name: /Files changed/ }).click()
        await page.waitForTimeout(600)
        await page.getByRole("radio", { name: "Request changes" }).click()
        await page
          .getByRole("textbox", { name: "Review summary" })
          .fill("Reject negative days in rangeOf and add a test for it.")
        await page.getByText("Clamp this to").hover()
        await page
          .getByRole("button", { name: /^Reply on GitHub/ })
          .first()
          .click()
        await page.keyboard.type("Done in 9f1c2e7: it clamps to MAX_DAYS now.")
        await page.waitForTimeout(300)
      },
    },
    {
      file: "m7-rebase-conflict-helper.png",
      scenario: "rebase-conflict-helper",
      act: async () => {
        await page.getByRole("button", { name: "Sync with origin" }).click()
        await page.waitForTimeout(700)
      },
    },
    {
      file: "m7-transcript-search-and-meters.png",
      scenario: "transcript-search-and-meters",
      act: async () => {
        await page
          .getByRole("textbox", { name: /Message/ })
          .first()
          .click()
        await page.keyboard.press("Control+f")
        await page.waitForTimeout(300)
        await page.keyboard.type("auth")
        await page.keyboard.press("Enter")
        await page.keyboard.press("Enter")
        await page.waitForTimeout(900)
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
