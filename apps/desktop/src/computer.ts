import { COMPUTER_CHANNELS, type ComputerSettings } from "@humanity/contracts"
import { app, ipcMain, powerSaveBlocker, type WebContents } from "electron"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { makeKeepAwake } from "./awake.ts"

const HIDDEN = "--hidden"

/** Started by the system as the human signed in, so no window opens. */
export const startedAtLogin = (): boolean =>
  process.argv.includes(HIDDEN) ||
  (process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin)

export const installComputer = ({
  userDataDir,
  isAppContents,
}: {
  readonly userDataDir: string
  readonly isAppContents: (contents: WebContents) => boolean
}) => {
  const settingsPath = join(userDataDir, "keep-awake")
  let keepsAwake = true
  try {
    keepsAwake = readFileSync(settingsPath, "utf8").trim() !== "off"
  } catch {}

  const awake = makeKeepAwake(
    {
      start: () => powerSaveBlocker.start("prevent-app-suspension"),
      stop: (id) => void powerSaveBlocker.stop(id),
    },
    keepsAwake,
  )

  // In development the system would open Electron itself, without the app.
  const loginSupported = app.isPackaged && process.platform !== "linux"
  const settings = (): ComputerSettings => ({
    keepAwake: keepsAwake,
    openAtLogin: loginSupported
      ? app.getLoginItemSettings({ args: [HIDDEN] }).openAtLogin
      : undefined,
  })

  const handle = (channel: string, change: (on: boolean) => void) =>
    ipcMain.handle(channel, (event, on: unknown) => {
      if (!isAppContents(event.sender)) throw new Error("Only Humanity's own page can do this.")
      if (typeof on === "boolean") change(on)
      return settings()
    })

  handle(COMPUTER_CHANNELS.settings, () => undefined)
  handle(COMPUTER_CHANNELS.setKeepAwake, (on) => {
    keepsAwake = on
    writeFileSync(settingsPath, on ? "on" : "off")
    awake.setEnabled(on)
  })
  handle(COMPUTER_CHANNELS.setOpenAtLogin, (on) => {
    if (loginSupported) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] })
  })

  return { setWorking: awake.setWorking }
}
