import {
  describePageIssue,
  filterPageIssues,
  type PageIssue,
  type PageIssueFilter,
  plural,
} from "@humanity/contracts"
import { sourceFromStack } from "./capture.ts"

const MAX_REPORT_ISSUES = 50
const MAX_INSPECT_TEXT = 12_000

export const issuesReport = (
  url: string,
  issues: ReadonlyArray<PageIssue>,
  since: number | null,
  kind: PageIssueFilter,
): string => {
  const fresh = filterPageIssues(issues, kind).filter((issue) => since === null || issue.id > since)
  const cursor = issues.at(-1)?.id ?? since ?? 0
  const what =
    kind === "console"
      ? "console errors"
      : kind === "network"
        ? "failed requests"
        : "console errors or failed requests"
  if (fresh.length === 0) {
    return `${url}: no ${what}${since === null ? "" : ` after #${since}`}. Cursor: ${cursor}.`
  }
  const shown = fresh.slice(-MAX_REPORT_ISSUES)
  const skipped = fresh.length - shown.length
  return [
    `${url}: ${plural(fresh.length, "issue")}${skipped > 0 ? `, the last ${shown.length} shown` : ""}, oldest first.`,
    ...shown.map((issue) => `#${issue.id} ${issue.at.slice(11, 19)} ${describePageIssue(issue)}`),
    `Cursor: ${cursor}. Pass since: ${cursor} to read only newer ones.`,
  ].join("\n")
}

export const pngSize = (
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | undefined => {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

export const toBase64 = (bytes: Uint8Array): string => {
  let binary = ""
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

export const rectScript = (selector: string) => String.raw`(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) return null
  el.scrollIntoView({ block: "center", inline: "center" })
  const box = el.getBoundingClientRect()
  return { x: box.left, y: box.top, width: box.width, height: box.height }
})()`

export interface InspectedElement {
  readonly tag: string
  readonly id: string
  readonly classes: string
  readonly text: string
  readonly attributes: ReadonlyArray<readonly [string, string]>
  readonly box: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
  readonly visible: boolean
  readonly styles: ReadonlyArray<readonly [string, string]>
  readonly component: string | null
  readonly source: string | null
  readonly stack: string | null
}

export interface InspectedControl {
  readonly role: string
  readonly label: string
  readonly selector: string
}

export type Inspection =
  | {
      readonly kind: "selector"
      readonly url: string
      readonly selector: string
      readonly total: number
      readonly elements: ReadonlyArray<InspectedElement>
    }
  | { readonly kind: "invalid"; readonly selector: string; readonly reason: string }
  | {
      readonly kind: "page"
      readonly url: string
      readonly title: string
      readonly size: { readonly width: number; readonly height: number }
      readonly headings: ReadonlyArray<string>
      readonly controls: ReadonlyArray<InspectedControl>
      readonly text: string
    }

export const inspectScript = (selector: string | null) => String.raw`(() => {
  const clip = (text, max) => { const t = (text || "").replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max) + "…" : t }
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }
  const pathOf = (el) => {
    if (el.id) return "#" + CSS.escape(el.id)
    const parts = []
    for (let node = el; node && node.nodeType === 1 && parts.length < 4; node = node.parentElement) {
      let part = node.tagName.toLowerCase()
      if (node.id) { parts.unshift("#" + CSS.escape(node.id)); break }
      const parent = node.parentElement
      if (parent) { const same = [...parent.children].filter((c) => c.tagName === node.tagName); if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")" }
      parts.unshift(part)
    }
    return parts.join(" > ")
  }
  const react = (el) => {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"))
    if (!key) return { component: null, source: null, stack: null }
    const own = el[key]
    let name = null, owner = null
    for (let fiber = own.return; fiber; fiber = fiber.return) {
      const type = fiber.type
      if (typeof type === "function") { name = type.displayName || type.name || null; owner = fiber; break }
      if (type && typeof type === "object" && (type.render || type.type)) { const inner = type.render || type.type; name = type.displayName || inner.displayName || inner.name || null; owner = fiber; break }
    }
    const source = own._debugSource || (owner && owner._debugSource) || null
    return {
      component: name,
      source: source ? source.fileName + ":" + source.lineNumber : null,
      stack: own._debugStack && own._debugStack.stack ? String(own._debugStack.stack) : null,
    }
  }
  const selector = ${JSON.stringify(selector)}
  if (selector !== null) {
    let found
    try { found = [...document.querySelectorAll(selector)] } catch (e) { return { kind: "invalid", selector, reason: String(e && e.message || e) } }
    const styleNames = ["display", "position", "color", "background-color", "font-size", "font-weight", "opacity", "z-index", "overflow"]
    return {
      kind: "selector", url: location.href, selector, total: found.length,
      elements: found.slice(0, 20).map((el) => {
        const box = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          tag: el.tagName.toLowerCase(), id: el.id || "", classes: clip(typeof el.className === "string" ? el.className : "", 160),
          text: clip(el.innerText || el.textContent, 300),
          attributes: [...el.attributes].filter((a) => !["class", "id", "style"].includes(a.name)).slice(0, 12).map((a) => [a.name, clip(a.value, 120)]),
          box: { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) },
          visible: visible(el),
          styles: styleNames.map((n) => [n, style.getPropertyValue(n)]),
          ...react(el),
        }
      }),
    }
  }
  const controls = [...document.querySelectorAll("a[href], button, input, select, textarea, [role=button], [role=link], [role=tab], [role=checkbox], [role=menuitem]")]
    .filter(visible).slice(0, 60)
    .map((el) => ({
      role: el.getAttribute("role") || (el.tagName === "INPUT" ? "input:" + (el.getAttribute("type") || "text") : el.tagName.toLowerCase()),
      label: clip(el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || el.value || "", 80),
      selector: pathOf(el),
    }))
  return {
    kind: "page", url: location.href, title: document.title,
    size: { width: innerWidth, height: innerHeight },
    headings: [...document.querySelectorAll("h1, h2, h3")].filter(visible).slice(0, 20).map((h) => h.tagName.toLowerCase() + " " + clip(h.innerText, 120)),
    controls,
    text: clip(document.body ? document.body.innerText : "", 3000),
  }
})()`

const sourceOf = (element: InspectedElement): string | null => {
  if (element.source !== null) return element.source
  if (element.stack === null) return null
  const found = sourceFromStack(element.stack)
  return found === undefined ? null : `${found.file}:${found.line}`
}

const describeElement = (element: InspectedElement, index: number): string => {
  const name = `${element.tag}${element.id === "" ? "" : `#${element.id}`}${element.classes === "" ? "" : `.${element.classes.split(" ").filter(Boolean).slice(0, 4).join(".")}`}`
  const source = sourceOf(element)
  return [
    `${index + 1}. <${name}> at ${element.box.x},${element.box.y} ${element.box.width}×${element.box.height}${element.visible ? "" : " (not visible)"}`,
    ...(element.component === null
      ? []
      : [`   component: ${element.component}${source === null ? "" : ` (${source})`}`]),
    ...(element.text === "" ? [] : [`   text: ${element.text}`]),
    ...(element.attributes.length === 0
      ? []
      : [
          `   attributes: ${element.attributes.map(([key, value]) => `${key}="${value}"`).join(" ")}`,
        ]),
    `   styles: ${element.styles
      .filter(([, value]) => value !== "" && value !== "normal" && value !== "auto")
      .map(([key, value]) => `${key}: ${value}`)
      .join("; ")}`,
  ].join("\n")
}

export const formatInspection = (inspection: Inspection): string => {
  const text = (() => {
    switch (inspection.kind) {
      case "invalid":
        return `"${inspection.selector}" is not a valid CSS selector: ${inspection.reason}`
      case "selector":
        return inspection.total === 0
          ? `Nothing on ${inspection.url} matches "${inspection.selector}".`
          : [
              `${plural(inspection.total, "element")} on ${inspection.url} ${inspection.total === 1 ? "matches" : "match"} "${inspection.selector}"${inspection.total > inspection.elements.length ? `, the first ${inspection.elements.length} shown` : ""}:`,
              ...inspection.elements.map(describeElement),
            ].join("\n")
      case "page":
        return [
          `${inspection.title === "" ? "(untitled)" : inspection.title} · ${inspection.url} · viewport ${inspection.size.width}×${inspection.size.height}`,
          ...(inspection.headings.length === 0
            ? []
            : ["Headings:", ...inspection.headings.map((each) => `  ${each}`)]),
          ...(inspection.controls.length === 0
            ? ["No visible links, buttons or fields."]
            : [
                "Visible controls (role, label, selector):",
                ...inspection.controls.map(
                  (control) => `  ${control.role} "${control.label}" ${control.selector}`,
                ),
              ]),
          "Text:",
          inspection.text,
        ].join("\n")
    }
  })()
  return text.length > MAX_INSPECT_TEXT ? `${text.slice(0, MAX_INSPECT_TEXT)}…` : text
}
