import {
  answerWith,
  calls,
  dropSocket,
  installMockSocket,
  pushTo,
  unmockedCalls,
} from "./mockSocket.ts"
import { scenarios } from "./scenarios/index.ts"

const params = new URLSearchParams(window.location.search)
const name = params.get("scenario") ?? ""
const scenario = scenarios[name]
if (scenario === undefined) {
  document.body.textContent = `Unknown scenario "${name}". Known: ${Object.keys(scenarios).join(", ")}`
} else {
  localStorage.clear()
  localStorage.setItem("humanity.token", "screenshot-token")
  localStorage.setItem("humanity.theme", params.get("theme") ?? "dark")
  localStorage.setItem("humanity.onboarding.completed", "1")
  for (const [key, stored] of Object.entries(scenario.storage ?? {})) {
    localStorage.setItem(key, stored)
  }
  const realFetch = window.fetch.bind(window)
  window.fetch = (input, init) =>
    String(input instanceof Request ? input.url : input).includes("/api/auth")
      ? Promise.resolve(new Response("{}", { status: 200 }))
      : realFetch(input, init)
  installMockSocket(scenario.handlers)
  Object.assign(window, {
    __unmockedCalls: unmockedCalls,
    __calls: calls,
    __dropSocket: dropSocket,
    __pushTo: pushTo,
    __answerWith: answerWith,
  })
  window.history.replaceState(null, "", scenario.path)
  scenario.before?.()
  await import("../../src/main.tsx")
  scenario.after?.()
}
