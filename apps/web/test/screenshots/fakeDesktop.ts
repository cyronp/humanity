import type {
  DesktopPreviewBridge,
  HumanityDesktop,
  PreviewNetworkIssue,
} from "@humanity/contracts"

export interface FakeConsoleError {
  readonly message: string
  readonly sourceId: string
  readonly line: number
}

export interface FakeRequestFailure {
  readonly method: string
  readonly url: string
  readonly status: number | null
  readonly errorText: string
  readonly durationMs: number | null
}

export interface FakePage {
  readonly title: string
  readonly html: string
  /** Runs what Humanity runs in a page, for scenarios that look into it. */
  readonly live?: boolean
  readonly consoleErrors?: ReadonlyArray<FakeConsoleError>
  readonly failures?: ReadonlyArray<FakeRequestFailure>
}

const networkListeners = new Set<(issue: PreviewNetworkIssue) => void>()

const firePage = (pages: Readonly<Record<string, FakePage>>, url: string) =>
  Object.entries(pages).find(([prefix]) => url.startsWith(prefix))?.[1]

const blankPng = (): Uint8Array => {
  const canvas = document.createElement("canvas")
  canvas.width = 2
  canvas.height = 2
  const data = atob(canvas.toDataURL("image/png").split(",")[1] ?? "")
  return Uint8Array.from(data, (char) => char.charCodeAt(0))
}

const event = (type: string, fields: Record<string, unknown> = {}) =>
  Object.assign(new Event(type), fields)

export const installFakeDesktop = (pages: Readonly<Record<string, FakePage>>) => {
  let nextId = 100

  class FakeWebview extends HTMLElement {
    readonly contentsId = nextId++
    private frame: HTMLIFrameElement | undefined
    private url = ""
    private ready = false

    static get observedAttributes() {
      return ["src"]
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null) {
      if (name === "src" && value !== null && value !== this.url) {
        this.url = value
        if (this.isConnected) this.load()
      }
    }

    connectedCallback() {
      if (this.frame !== undefined) return
      this.frame = document.createElement("iframe")
      this.frame.style.cssText = "border:0;width:100%;height:100%;background:white"
      this.appendChild(this.frame)
      if (this.url !== "") this.load()
    }

    private load() {
      const url = this.url
      setTimeout(() => {
        const page = firePage(pages, url)
        this.dispatchEvent(event("did-start-loading"))
        if (this.frame !== undefined) this.frame.srcdoc = page?.html ?? "<body></body>"
        this.dispatchEvent(event("did-navigate", { url, isMainFrame: true }))
        this.ready = true
        this.dispatchEvent(event("dom-ready"))
        this.dispatchEvent(event("page-title-updated", { title: page?.title ?? url }))
        this.dispatchEvent(event("did-stop-loading"))
        setTimeout(() => {
          for (const error of page?.consoleErrors ?? []) {
            this.dispatchEvent(event("console-message", { level: 3, ...error }))
          }
          for (const failure of page?.failures ?? []) {
            for (const listener of networkListeners) {
              listener({ guest: this.contentsId, ...failure })
            }
          }
        }, 120)
      }, 60)
    }

    loadURL(url: string) {
      this.url = url
      this.load()
      return Promise.resolve()
    }
    getURL() {
      return this.url
    }
    goBack() {}
    goForward() {}
    canGoBack() {
      return false
    }
    canGoForward() {
      return false
    }
    reload() {
      this.load()
    }
    reloadIgnoringCache() {
      this.load()
    }
    stop() {}
    findInPage() {
      return 0
    }
    stopFindInPage() {}
    setZoomFactor(zoom: number) {
      if (this.frame === undefined || firePage(pages, this.url)?.live !== true) return
      Object.assign(this.frame.style, {
        width: `${100 / zoom}%`,
        height: `${100 / zoom}%`,
        transform: `scale(${zoom})`,
        flex: "none",
        transformOrigin: "0 0",
      })
    }
    setAudioMuted() {}
    openDevTools() {}
    getWebContentsId() {
      return this.contentsId
    }
    async executeJavaScript(code: string): Promise<unknown> {
      if (!this.ready) throw new Error("not ready")
      if (firePage(pages, this.url)?.live !== true) return null
      const view = this.frame?.contentWindow as (Window & typeof globalThis) | null | undefined
      return view?.eval(code) as unknown
    }
  }

  if (customElements.get("fake-webview") === undefined) {
    customElements.define("fake-webview", FakeWebview)
    const create = document.createElement.bind(document)
    document.createElement = ((tag: string, options?: ElementCreationOptions) =>
      create(
        tag.toLowerCase() === "webview" ? "fake-webview" : tag,
        options,
      )) as typeof document.createElement
  }

  const preview: DesktopPreviewBridge = {
    setColorScheme: () => Promise.resolve(),
    clearData: () => Promise.resolve(),
    capture: () => Promise.resolve(blankPng()),
    prepareCapture: () => Promise.resolve(),
    saveRecording: () => Promise.resolve(""),
    reveal: () => Promise.resolve(),
    onOpenTab: () => () => undefined,
    onDownload: () => () => undefined,
    onShortcut: () => () => undefined,
    onNetworkIssue: (listener) => {
      networkListeners.add(listener)
      return () => void networkListeners.delete(listener)
    },
  }
  const computer = { keepAwake: true, openAtLogin: false }
  const desktop: HumanityDesktop = {
    preview,
    computer: {
      settings: () => Promise.resolve(computer),
      setKeepAwake: (keepAwake) => Promise.resolve({ ...computer, keepAwake }),
      setOpenAtLogin: (openAtLogin) => Promise.resolve({ ...computer, openAtLogin }),
    },
  }
  Object.defineProperty(window, "humanityDesktop", { value: desktop, configurable: true })
}
