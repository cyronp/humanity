import type { CaptureRect, ClickedElement, MeasuredBox } from "@humanity/contracts"
import { NAMING_JS } from "@/features/browser/capture"

export interface AdjustedElement {
  readonly selector: string
  readonly label: string
  readonly text: string
  readonly dx: number
  readonly dy: number
  readonly box: CaptureRect
}

export interface Adjustment {
  readonly url: string
  readonly viewport: { readonly width: number; readonly height: number }
  readonly elements: ReadonlyArray<AdjustedElement>
}

/** Pick several elements and drag them. What moves is a picture of the wish: the page's code stays. */
export const ADJUST_SCRIPT = String.raw`(() => new Promise((resolve) => {
  if (window.__humanityAdjust) window.__humanityAdjust.cancel()
  const host = document.createElement("div")
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none"
  const shadow = host.attachShadow({ mode: "closed" })
  shadow.innerHTML = '<style>.box{position:fixed;border:2px solid #3b82f6;background:rgba(59,130,246,.12);border-radius:2px}.hover{border-style:dashed;background:none}.tag{position:absolute;left:0;top:-20px;font:12px/1.5 system-ui,sans-serif;background:#1d4ed8;color:#fff;padding:0 6px;border-radius:4px;white-space:nowrap}.hint{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);font:12px/1.5 system-ui,sans-serif;background:#111827;color:#fff;padding:6px 12px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.3)}</style><div class="boxes"></div><div class="hint">Click to pick, Shift+click for more, drag or use the arrow keys to move · Enter when done · Esc cancels</div>'
  const boxes = shadow.querySelector(".boxes")
  document.documentElement.appendChild(host)
${NAMING_JS}
  const picked = new Map()
  let hovered = null
  let drag = null
  const frame = (el, state) => {
    const r = el.getBoundingClientRect()
    const box = document.createElement("div")
    box.className = state ? "box" : "box hover"
    Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" })
    if (state && (state.dx || state.dy)) {
      const tag = document.createElement("div")
      tag.className = "tag"
      tag.textContent = (state.dx >= 0 ? "+" : "") + state.dx + ", " + (state.dy >= 0 ? "+" : "") + state.dy
      box.append(tag)
    }
    boxes.append(box)
  }
  const draw = () => {
    boxes.replaceChildren()
    if (hovered && !picked.has(hovered)) frame(hovered)
    for (const [el, state] of picked) frame(el, state)
  }
  const pick = (el) => { if (!picked.has(el)) picked.set(el, { dx: 0, dy: 0, before: el.style.translate, box: el.getBoundingClientRect() }) }
  const shift = (dx, dy, from) => {
    for (const [el, state] of picked) {
      state.dx = (from ? from.get(el).dx : state.dx) + dx
      state.dy = (from ? from.get(el).dy : state.dy) + dy
      el.style.translate = state.dx + "px " + state.dy + "px"
    }
    draw()
  }
  const restore = () => { for (const [el, state] of picked) el.style.translate = state.before }
  const swallow = (event) => { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation() }
  const down = (event) => {
    swallow(event)
    const el = document.elementFromPoint(event.clientX, event.clientY)
    if (!el || el === document.documentElement || el === document.body) return
    const inside = [...picked.keys()].find((each) => each.contains(el))
    if (event.shiftKey) {
      if (inside) { inside.style.translate = picked.get(inside).before; picked.delete(inside) } else pick(el)
    } else if (!inside) {
      if ([...picked.values()].every((state) => !state.dx && !state.dy)) picked.clear()
      pick(el)
    }
    drag = event.shiftKey ? null : { x: event.clientX, y: event.clientY, from: new Map([...picked].map(([key, state]) => [key, { dx: state.dx, dy: state.dy }])) }
    draw()
  }
  const move = (event) => {
    if (drag) { swallow(event); shift(Math.round(event.clientX - drag.x), Math.round(event.clientY - drag.y), drag.from); return }
    hovered = document.elementFromPoint(event.clientX, event.clientY)
    draw()
  }
  const up = (event) => { swallow(event); drag = null }
  const STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  const key = (event) => {
    if (event.key === "Escape") { swallow(event); finish(null) }
    else if (event.key === "Enter") { swallow(event); done() }
    else if (STEP[event.key] && picked.size) { swallow(event); const by = event.shiftKey ? 10 : 1; shift(STEP[event.key][0] * by, STEP[event.key][1] * by) }
  }
  const done = () => {
    const elements = [...picked].map(([el, state]) => ({
      selector: selector(el),
      label: label(el),
      text: (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 80),
      dx: state.dx,
      dy: state.dy,
      box: { x: Math.round(state.box.left), y: Math.round(state.box.top), width: Math.round(state.box.width), height: Math.round(state.box.height) },
    }))
    finish(elements.length ? { url: location.href, viewport: { width: innerWidth, height: innerHeight }, elements } : null)
  }
  const events = [["mousedown", down], ["mousemove", move], ["mouseup", up], ["click", swallow], ["keydown", key], ["scroll", draw]]
  const finish = (value) => {
    for (const [name, listener] of events) removeEventListener(name, listener, true)
    restore()
    host.remove()
    delete window.__humanityAdjust
    resolve(value)
  }
  for (const [name, listener] of events) addEventListener(name, listener, true)
  window.__humanityAdjust = { cancel: () => finish(null), done }
}))()`

export const CANCEL_ADJUST_SCRIPT = `window.__humanityAdjust && window.__humanityAdjust.cancel(); true`
export const FINISH_ADJUST_SCRIPT = `window.__humanityAdjust && window.__humanityAdjust.done(); true`

export interface PageFrame {
  readonly url: string
  readonly width: number
  readonly height: number
  readonly scrollX: number
  readonly scrollY: number
}

export const FRAME_SCRIPT = `({ url: location.href, width: innerWidth, height: innerHeight, scrollX: Math.round(scrollX), scrollY: Math.round(scrollY) })`

/** Goes to a scroll position and answers once fonts and two frames have settled. */
export const settleScript = (x: number, y: number) => `(async () => {
  await Promise.race([document.fonts ? document.fonts.ready : null, new Promise((r) => setTimeout(r, 2000))])
  scrollTo({ left: ${Number(x)}, top: ${Number(y)}, behavior: "instant" })
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  return true
})()`

export interface RecordedClick extends ClickedElement {
  readonly name: string
  readonly at: number
}

const RECORDED = "__humanity_steps"

/**
 * Starts listening when nothing listens yet, and hands over the clicks since the last time.
 * They wait in the page's session storage, so one that leaves the page is not lost.
 */
export const DRAIN_CLICKS_SCRIPT = String.raw`(() => {
  const KEY = "${RECORDED}"
  if (!window.__humanityRecord) {
${NAMING_JS}
    const listener = (event) => {
      if (!event.isTrusted) return
      const el = event.target instanceof Element ? event.target.closest("a, button, input, select, textarea, label, summary, [role], [onclick]") || event.target : null
      if (!el) return
      const field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
      const text = el.getAttribute("aria-label") || (field ? el.getAttribute("placeholder") || el.getAttribute("name") : el.innerText) || el.getAttribute("title") || label(el)
      const list = JSON.parse(sessionStorage.getItem(KEY) || "[]")
      list.push({ selector: selector(el), label: String(text).trim().replace(/\s+/g, " ").slice(0, 120), tag: el.tagName, type: el.getAttribute("type") || "", role: el.getAttribute("role") || "", name: el.getAttribute("name") || el.id || "", inForm: el.closest("form") !== null, at: Date.now() })
      sessionStorage.setItem(KEY, JSON.stringify(list))
    }
    addEventListener("click", listener, true)
    window.__humanityRecord = { stop: () => { removeEventListener("click", listener, true); sessionStorage.removeItem(KEY); delete window.__humanityRecord } }
  }
  const list = JSON.parse(sessionStorage.getItem(KEY) || "[]")
  sessionStorage.removeItem(KEY)
  return { url: location.href, clicks: list }
})()`

export const STOP_RECORDING_SCRIPT = `window.__humanityRecord && window.__humanityRecord.stop(); true`

export interface FoundElement {
  readonly count: number
  readonly visible: boolean
  readonly covered: boolean
  readonly text: string
}

export const findScript = (selector: string) => String.raw`(() => {
  let found
  try { found = [...document.querySelectorAll(${JSON.stringify(selector)})] } catch { return { count: 0, visible: false, covered: false, text: "" } }
  const el = found[0]
  if (!el) return { count: 0, visible: false, covered: false, text: "" }
  if (found.length === 1) el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  const r = el.getBoundingClientRect()
  const s = getComputedStyle(el)
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return {
    count: found.length,
    visible: r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0,
    covered: top !== null && !el.contains(top) && !top.contains(el),
    text: (el.innerText || el.value || "").replace(/\s+/g, " ").trim().slice(0, 2000),
  }
})()`

export const clickScript = (selector: string) => `(() => {
  const found = document.querySelectorAll(${JSON.stringify(selector)})
  if (found.length !== 1) return false
  found[0].click()
  return true
})()`

export const measureScript = (selectors: ReadonlyArray<string>) => `(() => {
  return ${JSON.stringify(selectors)}.flatMap((selector) => {
    const el = document.querySelector(selector)
    if (!el) return []
    const r = el.getBoundingClientRect()
    return [{ selector, x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }]
  })
})()`

export type MeasuredBoxes = ReadonlyArray<MeasuredBox>
