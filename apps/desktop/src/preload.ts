import {
  COMPUTER_CHANNELS,
  type DesktopComputerBridge,
  type DesktopPreviewBridge,
  type HumanityDesktop,
  PREVIEW_CHANNELS,
  type PreviewDownload,
  type PreviewNetworkIssue,
  type PreviewOpenTab,
  type PreviewShortcut,
} from "@humanity/contracts"
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"

const subscribe =
  <T>(channel: string) =>
  (listener: (value: T) => void) => {
    const handler = (_event: IpcRendererEvent, value: T) => listener(value)
    ipcRenderer.on(channel, handler)
    return () => void ipcRenderer.removeListener(channel, handler)
  }

const preview: DesktopPreviewBridge = {
  setColorScheme: (guest, scheme) =>
    ipcRenderer.invoke(PREVIEW_CHANNELS.setColorScheme, guest, scheme),
  clearData: () => ipcRenderer.invoke(PREVIEW_CHANNELS.clearData),
  capture: (guest, options) => ipcRenderer.invoke(PREVIEW_CHANNELS.capture, guest, options),
  prepareCapture: (guest) => ipcRenderer.invoke(PREVIEW_CHANNELS.prepareCapture, guest),
  saveRecording: (threadId, data) =>
    ipcRenderer.invoke(PREVIEW_CHANNELS.saveRecording, threadId, data),
  reveal: (path) => ipcRenderer.invoke(PREVIEW_CHANNELS.reveal, path),
  onOpenTab: subscribe<PreviewOpenTab>(PREVIEW_CHANNELS.openTab),
  onDownload: subscribe<PreviewDownload>(PREVIEW_CHANNELS.download),
  onShortcut: subscribe<PreviewShortcut>(PREVIEW_CHANNELS.shortcut),
  onNetworkIssue: subscribe<PreviewNetworkIssue>(PREVIEW_CHANNELS.networkIssue),
}

const computer: DesktopComputerBridge = {
  settings: () => ipcRenderer.invoke(COMPUTER_CHANNELS.settings),
  setKeepAwake: (on) => ipcRenderer.invoke(COMPUTER_CHANNELS.setKeepAwake, on),
  setOpenAtLogin: (on) => ipcRenderer.invoke(COMPUTER_CHANNELS.setOpenAtLogin, on),
}

const desktop: HumanityDesktop = { preview, computer }

contextBridge.exposeInMainWorld("humanityDesktop", desktop)
