---
name: ui-visual-review
description: >-
  Use whenever creating a new UI component or refactoring an existing UI component
  under apps/web/src/. Captures deterministic screenshots before/after or with two
  visual options so the human can review the UI visually.
---

# UI Visual Review Workflow

Follow this workflow whenever you create or refactor a UI component under `apps/web/src/`.

## 1. Pick the Review Tier

- **Visual or layout refactor** (changing layout, density, hierarchy, or styling):
  Capture **3 screenshots** at the same viewport and theme:
  1. `before.png` — the current UI _before_ making edits.
  2. `option-a.png` — first viable layout/visual approach.
  3. `option-b.png` — second genuinely distinct layout/visual approach (different structure, density, or hierarchy — not a trivial color tweak).
     Build the better option, then present all 3 with a 1-line tradeoff per option and say which one you built and why. Wait for a pick first only when the human asked to choose.
- **Code-only UI refactor** (extracting hooks/subcomponents, cleanup, performance — intended to look identical):
  Capture **2 screenshots** (`before.png` and `after.png`) to confirm there is no visual regression. Do not invent alternative redesigns.
- **New UI component**:
  Capture **1 screenshot** (`implemented.png`) of the implemented component in context. If the component has distinct key states (for example empty, loading, or error), capture those too when helpful.

## 2. Capture Defaults

- **Theme**: Dark theme (`theme=dark`) by default. Capture light theme only if the human asks or the change introduces custom light-mode surfaces/tokens.
- **Viewport**: Use the same viewport across all comparison shots (default `1440x900`, or the narrowest target width for responsive components).
- **Output path**: Save PNGs under `docs/screenshots/ui-review/<component-slug>/` (`docs/screenshots/` is already gitignored). Never commit temporary review screenshots unless asked.

## 3. How to Capture

1. **Prefer the deterministic screenshot harness** when a matching scenario exists in `apps/web/test/screenshots/scenarios/` (or add a small scenario if needed):
   - Start Vite (`npm run dev --workspace=@humanity/web`) and open `/test/screenshots/harness.html?scenario=<name>&theme=dark`.
   - Wait for fonts (`document.fonts.ready`) and settle animations before capturing.
   - Check for console/page errors and `window.__unmockedCalls`.
2. **Otherwise use the running app** (`npm run dev`) with Humanity's `preview_screenshot` tool (or available browser automation), targeting the component or view.

## 4. Prototyping Option A and Option B Cleanly

- Capture `before.png` first, before editing component code.
- Keep Option A and Option B lightweight (for example, a temporary variant toggle in the component/harness or a lightweight preview using the app's existing Tailwind/shadcn tokens) instead of writing two full production-wired implementations and tests up front.
- Once an option is chosen, remove any temporary variant scaffolding, finish the implementation, and run `npm run lint`, `npm run typecheck`, and `npm run test`.
