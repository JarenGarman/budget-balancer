# ADR 0013: Catppuccin visual design with Manrope and group colours

- Status: accepted
- Date: 2026-12-09

## Context

Issue #51 asks for a deliberate visual design across every screen. Spec §6 leaves styling to the
builder. Until now each component had only the CSS it needed to work: grey neutrals, one blue
accent and the system font. The owner's complaints were the lack of colour, buttons with no
hover or press feedback, and the default font. They did not ask to change the layout or how
dense it is, so spec §5.10 stays as it is.

Fixed constraints: WCAG 2.2 AA (spec §2 and §5.10), and a strict CSP (`style-src 'self'`,
`default-src 'self'`) with no outside hosts, so any font must be served from the app itself
(spec §5.11).

## Decision

The owner chose the palette, font and colour use (2026-12-09), comparing mockups side by side.

- **Palette:** Catppuccin (MIT), Mocha for dark mode and Latte for light mode, with Mauve as the
  accent. The scheme follows `prefers-color-scheme`; there is no in-app switch.
- **Font:** Manrope (OFL-1.1), self-hosted from the `@fontsource-variable/manrope` package (the
  owner approved this dependency). Vite bundles the font file, so the CSP needs no change.
  `system-ui` stays as the fallback. Money uses tabular figures.
- **Colour use:** each group has its own colour: Needs blue, Wants peach, Savings green. The
  colours appear on the summary bars, group headings, column top borders and phone tabs. Mauve
  is the colour for actions and selections (primary buttons, the selected tier, the selected
  tab, focus rings, links). Labels and percentages stay, so colour is never the only signal.
- **Interaction:** controls that can be pressed change on hover (the background lifts, the
  border turns Mauve) and on press (they move down slightly). Primary buttons also get a soft
  Mauve glow on hover. Disabled controls show none of this. All motion stops under
  `prefers-reduced-motion: reduce`.
- **Tokens:** `src/app.css` defines semantic custom properties (surfaces, text, accent, group
  colours, danger, focus, radii, spacing and motion) once for each scheme. Components use only
  these properties, never literal colours.
- **Contrast:** wherever a Catppuccin colour misses WCAG AA against the surface it is used on
  (for example Latte's peach and green as bar fills, or `subtext0` as text), it is darkened until
  it passes: 4.5:1 for text and 3:1 for UI parts and bars. Every Mocha value is stock Catppuccin. The adjusted
  values are recorded next to the tokens. This adjustment was the builder's call.

### Adjusted values (builder's call, 2026-12-09)

- **Latte panels are white (`#ffffff`)** on a Latte base (`#eff1f5`) page. Mauve on Latte mantle
  is only 4.45:1.
- **Latte `--muted` is subtext1 (`#5c5f77`).** subtext0 is 4.37:1 on base.
- **Latte Wants `#c74a09` and Savings `#2a7d1b`.** These are peach `#fe640b` and green `#40a02b`,
  darkened so the group headings reach 4.5:1 on panels.
- **Latte `--border` is overlay2 (`#7c7f93`) and Mocha `--border` is overlay0 (`#6c7086`).**
  Both reach 3:1.
- **Group-coloured text appears only on panels (`--surface`), never on the page.** Latte blue is
  4.34:1 on base.
- **Vite keeps `.woff2` files as files (`build.assetsInlineLimit`).** Vite inlined the smallest
  subset (Cyrillic Extended, about 2.6 KB) as a `data:` URL, which the CSP's `font-src` refuses.

## Alternatives

- **Mauve accent only:** calmer, but it does not answer the "lack of colour" complaint, and the
  groups look the same.
- **Rich colour (tinted columns, a colour for each tier):** five tier colours next to three group
  colours become busy in a long list of goals.
- **Other fonts compared:** Inter, Plus Jakarta Sans and Atkinson Hyperlegible Next.
- **Font files copied into the repository:** no dependency, but updates are manual. The
  Fontsource package is versioned and is covered by `pnpm audit` and `pnpm licenses list`.
- **`@catppuccin/palette` or Tailwind with a Catppuccin plugin:** a dependency to supply a few
  dozen hex values, or a rewrite of every component's styles. Neither is worth it for a restyle.

## Consequences

- The font ships as six WOFF2 subsets split by `unicode-range`. A browser downloads only the
  ones the page's text needs: for English that is the Latin subset, about 24 KB, on first load.
- A later change to a colour or a spacing value happens in one place, `src/app.css`.
- The e2e accessibility checks run axe in both colour schemes, so a contrast regression in
  either scheme fails CI.
