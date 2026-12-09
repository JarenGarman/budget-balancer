# Visual Design (Issue #51) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **As built:** where this plan and the build differ, ADR 0013 and the as-built note in Task 10's
> section of `docs/design/plan.md` are right. The main differences: the contrast helpers live
> inside `src/theme.test.ts` (no `src/theme.ts`); Latte panels are white on a Latte-base page;
> in forced colours, selections use the system `Highlight` colours instead of an outline; and the
> primary-button hover test checks `box-shadow`, with separate tests for other buttons.

**Goal:** Restyle every screen with Catppuccin Mocha/Latte, Manrope, group colours and hover/press
states, with no change to layout or behaviour.

**Architecture:** All colour, type, radius, spacing and motion values live as CSS custom
properties in `src/app.css`, one block for each colour scheme. Global element styles (buttons,
inputs, links, focus) live there too. Components keep their scoped `<style>` blocks but use only
the tokens. Tests guard the tokens' contrast, the absence of literal colours in components, and
the rendered result in both schemes.

**Tech Stack:** Svelte 5, Vite 8, plain CSS, `@fontsource-variable/manrope` (approved new
dependency), Vitest (jsdom), Playwright with `@axe-core/playwright`.

**Spec:** `docs/adr/0013-catppuccin-visual-design.md` (the design), plus spec §5.10 (layout and
WCAG) and §5.11 (no outside hosts) in `docs/design/spec.md`.

## Global Constraints

- WCAG 2.2 AA: text contrast 4.5:1, large text and UI parts 3:1, in both schemes; colour is
  never the only signal; focus visible; targets at least 24×24 px (spec §5.10).
- CSP stays `style-src 'self'`, `default-src 'self'`: no inline `style=""` attributes, no
  outside font host. `public/_headers` is not edited.
- Layout, DOM structure, text and behaviour do not change. Every existing unit and e2e test
  passes unchanged.
- Colours: Catppuccin Mocha (dark) and Latte (light), accent Mauve. Mocha `#cba6f7`, Latte
  `#8839ef`. Group colours: Needs blue, Wants peach, Savings green. A Catppuccin value that fails
  contrast where it is used is adjusted, with a comment on the token giving the original value.
- Scheme follows `prefers-color-scheme`. Light (Latte) is the default; Mocha is the
  `@media (prefers-color-scheme: dark)` override, matching today's structure.
- Motion: at most 150 ms; none under `prefers-reduced-motion: reduce`.

## Review Focus

1. Windows High Contrast / `forced-colors: active`: custom backgrounds vanish, so a selected
   tier, tab or lock must still be told apart. Keep a border or outline on selected states.
   Covered by Task 3, Step 5.
2. A disabled primary button on hover: it must not glow or lift. Covered by Task 2, Step 1.
3. `<meter>` in WebKit and Chromium: the group colour must reach the bar through the
   vendor pseudo-elements, not only through `accent-color`. Covered by Task 3, Step 1.
4. Narrow phones (320 px wide) and 200% zoom: the bigger font must not make the pinned summary
   or tier buttons overflow sideways. Covered by Task 4, Step 3.
5. Font load failure: the system fallback must keep metrics close enough that nothing overlaps.
   Covered by the `system-ui` fallback in Task 1, and checked by eye in Task 4's screenshots.

---

### Task 1: Tokens and font

**Files:**

- Modify: `package.json`, `pnpm-lock.yaml` (`pnpm add @fontsource-variable/manrope`)
- Modify: `src/app.css` (token blocks, `@import`, `font-family`, `font-variant-numeric`)
- Create: `src/theme.ts` (contrast helpers), `src/theme.test.ts`

**Interfaces:**

- Produces (CSS custom properties, in both scheme blocks): `--canvas` (page background:
  Latte `mantle`, Mocha `mantle`), `--surface` (panels: `base`), `--surface-raised` (inputs,
  hover: `surface0`), `--text`, `--muted`, `--border`, `--accent`, `--on-accent`, `--danger`,
  `--focus`, `--need`, `--want`, `--savings`, `--hover-border` (= accent), `--glow` (accent at 30%
  opacity, via `color-mix`), `--radius` (0.6rem), `--radius-pill` (999px), `--duration` (150ms),
  `--ease`. The existing `--space-1`…`--space-4` stay.
- Produces (`src/theme.ts`): `contrastRatio(a: string, b: string): number` (hex `#rrggbb`
  only; throws `RangeError` on anything else) and `readTokens(css: string, scheme: 'light' |
'dark'): Record<string, string>` (the `:root` block for light, the dark media block merged over
  it for dark).

- [ ] **Step 1: Failing test** `src/theme.test.ts`:
  - `contrastRatio('#000000', '#ffffff')` is 21; `contrastRatio('#cba6f7', '#1e1e2e')` > 4.5;
    `contrastRatio('red', '#fff')` throws `RangeError`.
  - Reads `src/app.css` with `readFileSync`. For both schemes: `--text`, `--muted`, `--accent`
    and `--danger` against `--surface` and `--canvas` ≥ 4.5; `--on-accent` on `--accent` ≥ 4.5;
    `--border`, `--focus`, `--need`, `--want` and `--savings` against `--surface` ≥ 3;
    `--accent` is `#8839ef` (light) and `#cba6f7` (dark).
- [ ] **Step 2:** `pnpm test src/theme.test.ts`: FAIL (no `theme.ts`).
- [ ] **Step 3:** Implement `src/theme.ts` (WCAG relative-luminance formula) and rewrite the
      token blocks in `src/app.css`. Body background uses `--canvas`. `@import
'@fontsource-variable/manrope';` at the top of `app.css`; `font-family: 'Manrope Variable',
system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`. Add `font-variant-numeric:
tabular-nums` to `input`, `meter` labels and money text (`.money`, `.total`).
- [ ] **Step 4:** `pnpm test src/theme.test.ts`: PASS. Adjust any failing Catppuccin value and
      comment the original.
- [ ] **Step 5:** `pnpm licenses list` shows OFL-1.1 for the font; `pnpm audit
--audit-level=high` passes; `pnpm build` and check that `dist/` holds a `.woff2` file and no
      `fonts.googleapis.com` reference.
- [ ] **Step 6: Commit** `feat: Catppuccin tokens and self-hosted Manrope`.

### Task 2: Hover, press and motion

**Files:**

- Modify: `src/app.css` (button, select, input, link, focus rules)
- Create: `tests/e2e/style.spec.ts`

**Interfaces:**

- Consumes: Task 1 tokens.

- [ ] **Step 1: Failing e2e test** `tests/e2e/style.spec.ts` (chromium-desktop and webkit; hover
      tests skip `hasTouch` projects):
  - `buttons respond to hover`: on the connect screen, the computed `border-color` of
    "Connect YNAB" changes after `hover()`.
  - `a disabled button does not respond to hover`: set `disabled` on "Connect YNAB" through
    `locator.evaluate`, `hover({ force: true })`, then its computed `box-shadow` is `none` and
    its `border-color` equals the value before hovering.
  - `motion stops when the user asks for less`: with `page.emulateMedia({ reducedMotion:
'reduce' })`, a button's computed `transition-duration` is `0s`.
  - `uses Manrope`: `document.fonts.check('16px "Manrope Variable"')` is true after
    `document.fonts.ready`, and the body's computed `font-family` starts with `"Manrope Variable"`.
- [ ] **Step 2:** `pnpm e2e tests/e2e/style.spec.ts`: hover and motion tests FAIL.
- [ ] **Step 3:** In `src/app.css`: `button, select, input` get `transition` on
      `background-color, border-color, box-shadow, transform` at `var(--duration) var(--ease)`.
      `:hover:not(:disabled)` → `background: var(--surface-raised); border-color:
var(--hover-border)`. `:active:not(:disabled)` → `transform: translateY(1px)`.
      `button.primary:hover:not(:disabled)` → `box-shadow: 0 0 0 4px var(--glow)`. Links underline
      thicker on hover. `@media (prefers-reduced-motion: reduce)` sets `transition: none` and
      `transform: none` on all of them.
- [ ] **Step 4:** `pnpm e2e tests/e2e/style.spec.ts`: PASS in all three projects.
- [ ] **Step 5: Commit** `feat: hover, press and reduced-motion states`.

### Task 3: Group colours and component restyle

**Files:**

- Modify: `src/components/SummaryBar.svelte`, `GroupPanel.svelte`, `GoalRow.svelte`,
  `Workspace.svelte`, and the `<style>` block of every other component that needs it (panels
  use `--surface` on `--canvas`, `--radius`, and the badge, banner and disclosure styles).
- Create: `src/styles.test.ts`
- Modify: `tests/e2e/style.spec.ts`

**Interfaces:**

- Consumes: `--need`, `--want`, `--savings`, `--accent`, `--canvas`, `--surface` (Task 1).
- Produces: each group's wrapper (summary list item, group `section`, tab) carries
  `data-group="need|want|savings"`; CSS sets `--group` from it (`[data-group='need'] { --group:
var(--need) }`, and so on) in `src/app.css`. Adding an attribute is the one markup change.

- [ ] **Step 1: Failing tests:**
  - `src/styles.test.ts`: every `src/**/*.svelte` file's `<style>` block contains no hex,
    `rgb(`, `hsl(` or named colour literal (allow `transparent`, `currentColor`, `inherit`).
  - `tests/e2e/style.spec.ts` `group colours`: in the workspace, the Needs, Wants and Savings
    headings' computed `color` (desktop) and the selected tab's `border-color` (phone) equal the
    resolved `--need`, `--want`, `--savings` values read from `getComputedStyle(document
.documentElement)`; the summary `meter` for Needs has
    `getComputedStyle(meter, '::-webkit-meter-optimum-value').backgroundColor` (Chromium/WebKit)
    equal to `--need`.
- [ ] **Step 2:** `pnpm test src/styles.test.ts` and `pnpm e2e tests/e2e/style.spec.ts`: FAIL.
- [ ] **Step 3:** Add `data-group` and the `--group` rules. Group headings and the summary's
      group labels use `color: var(--group)`; group sections get `border-block-start: 4px solid
var(--group)`; phone tabs get a `--group` bottom border, and the selected tab a Mauve fill
      (it is the selection). Meters: `appearance: none`, track `--surface-raised`, value bar
      `--group` through `::-webkit-meter-bar`, `::-webkit-meter-optimum-value`,
      `::-webkit-meter-suboptimum-value`, `::-webkit-meter-even-less-good-value` and
      `::-moz-meter-bar`. Panels: `--surface` on the `--canvas` page, `--radius`, no hard grey
      borders except `--border`. Replace any literal colour found by the unit test.
- [ ] **Step 4:** Both test files PASS.
- [ ] **Step 5:** Forced colours (Review Focus 1): selected tier, tab and lock keep a visible
      difference under `@media (forced-colors: active)` (a `2px solid CanvasText` outline). Add a
      chromium-desktop test with `page.emulateMedia({ forcedColors: 'active' })` asserting the
      selected tier's computed `outline-style` is `solid` and the others' is `none`.
- [ ] **Step 6: Commit** `feat: group colours and restyled components`.

### Task 4: Both schemes in the accessibility checks, narrow screens, docs

**Files:**

- Modify: `tests/e2e/a11y.spec.ts`, `tests/e2e/style.spec.ts`
- Modify: `docs/adr/0013-catppuccin-visual-design.md` (Status: accepted), `docs/design/plan.md`
  (as-built note in Task 10's section), `README.md` (one line on the font dependency, if the
  README lists dependencies)

- [ ] **Step 1: Failing test:** wrap each test body in `a11y.spec.ts` in a loop over
      `['light', 'dark'] as const`, calling `page.emulateMedia({ colorScheme })` before the first
      `goto`, with the scheme in the test title. Run it: it fails until any contrast fault left by
      Tasks 1–3 is fixed (if it passes at once, note that in the PR).
- [ ] **Step 2:** Fix what axe reports, in tokens first.
- [ ] **Step 3: Narrow screens** (Review Focus 4): in `style.spec.ts`, at a 320×640 viewport
      in the workspace, `document.documentElement.scrollWidth` is ≤ 320; at 1280×800 with
      `document.documentElement.style.fontSize = '200%'`, the same holds for 1280.
- [ ] **Step 4:** `pnpm check` and `pnpm e2e` green; `pnpm audit --audit-level=high` passes.
- [ ] **Step 5:** Screenshots for the PR: connect screen and workspace, iPhone 17 and desktop,
      light and dark, before (from `main`) and after. Kept out of the repository.
- [ ] **Step 6: Docs:** ADR 0013 to accepted, recording any token whose Catppuccin value was
      adjusted. As-built note in Task 10's section of `docs/design/plan.md`:
      `_As built (PR #<n>, issue #51):_` naming the new tokens, the `data-group` attribute and the
      `--group` rule, the `theme.ts` exports, and the rule that components use tokens only (enforced
      by `src/styles.test.ts`).
- [ ] **Step 7: Commit** `test: run accessibility checks in both colour schemes` (tests) and
      `docs: record the visual design` (docs) as separate commits.
