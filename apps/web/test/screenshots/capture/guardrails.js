;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ade-roadmap/"
  const scrollTo = (name) =>
    page.evaluate(
      (setting) =>
        document.querySelector(`[data-setting="${setting}"]`)?.scrollIntoView({ block: "start" }),
      name,
    )
  const shots = [
    {
      file: "m9-repo-config-trust-panel.png",
      scenario: "repo-config-trust-panel",
      viewport: { width: 1440, height: 1000 },
      act: () => scrollTo("Repository config"),
    },
    {
      file: "m9-permission-rules-and-budgets.png",
      scenario: "permission-rules-and-budgets",
      viewport: { width: 1440, height: 1000 },
      act: () => scrollTo("Permission rules"),
    },
    {
      file: "m9-allow-matching-rule.png",
      scenario: "allow-matching-rule",
      settle: true,
      act: async () => {
        const trigger = page.getByRole("button", { name: "More ways to allow" }).first()
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if ((await page.getByRole("menuitem", { name: /Allow matching/ }).count()) > 0) break
          await trigger.click()
          await page.waitForTimeout(500)
        }
        await page.getByRole("menuitem", { name: /Allow matching/ }).waitFor()
        await page.evaluate(() =>
          document
            .querySelector("[role=menu]")
            ?.getAnimations()
            .forEach((each) => each.finish()),
        )
      },
    },
    {
      file: "m9-budget-guardrail-banner.png",
      scenario: "budget-guardrail-banner",
      act: () => page.getByRole("status", { name: "Spend cap reached" }).waitFor(),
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
      if (shot.settle) {
        await shot.act()
        await page.waitForTimeout(250)
      }
    }
    await page.screenshot({ path: out + shot.file })
    unmocked.push(...(await page.evaluate(() => [...window.__unmockedCalls])))
  }
  return { problems, unmocked: [...new Set(unmocked)] }
}
