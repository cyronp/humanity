;async (page) => {
  const harness = "http://127.0.0.1:5179/test/screenshots/harness.html"
  const out = "docs/screenshots/ui-redesign/SIDE/"
  const click = async (role, name) => {
    await page.getByRole(role, { name }).first().click()
    await page.waitForTimeout(700)
  }
  const settle = () =>
    page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      await frame()
      await frame()
      for (const animation of document.getAnimations()) {
        if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish()
      }
      await frame()
    })
  const shots = [
    { file: "01-home-dark.png", scenario: "home" },
    { file: "02-home-light.png", scenario: "home", theme: "light" },
    { file: "03-home-first-run.png", scenario: "home-without-projects" },
    { file: "04-thread-dark.png", scenario: "transcript-search-and-meters" },
    { file: "05-thread-light.png", scenario: "transcript-search-and-meters", theme: "light" },
    {
      file: "06-thread-with-changes-dark.png",
      scenario: "file-overlap-radar",
      viewport: { width: 1680, height: 1000 },
    },
    {
      file: "07-thread-with-changes-light.png",
      scenario: "file-overlap-radar",
      theme: "light",
      viewport: { width: 1680, height: 1000 },
    },
    { file: "08-permission-request.png", scenario: "terminal-permission" },
    { file: "09-change-request.png", scenario: "protected-path" },
    {
      file: "10-approval-inbox.png",
      scenario: "approval-inbox",
      act: () => click("button", /^Approval inbox/),
    },
    { file: "11-settings.png", scenario: "home", act: () => click("button", "Settings") },
    {
      file: "12-command-palette.png",
      scenario: "home",
      act: async () => {
        await page.keyboard.press("Control+k")
        await page.waitForTimeout(600)
      },
    },
    { file: "13-terminals.png", scenario: "terminal-list-urls" },
    {
      file: "14-narrow.png",
      scenario: "file-overlap-radar",
      viewport: { width: 1024, height: 720 },
    },
  ]
  const problems = []
  const unmocked = []
  let current = ""
  page.on("pageerror", (error) => problems.push(`${current} pageerror: ${error.message}`))
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`${current} console: ${message.text()}`)
  })
  for (const shot of shots) {
    current = shot.file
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
      await page.waitForTimeout(400)
    }
    await settle()
    await page.screenshot({ path: out + shot.file })
    unmocked.push(...(await page.evaluate(() => [...window.__unmockedCalls])))
  }
  return { problems, unmocked: [...new Set(unmocked)] }
}
