# ADR 0001: Svelte 5, Valibot and plain `fetch`

- Status: accepted
- Date: 2026-12-05

## Context

Budget Balancer is a static, read-only YNAB companion used by two people on iPhones and on
desktop. Editing one goal must recalculate the whole split at once. Every API response is
external data and must be validated at the boundary. Runtime dependencies need the owner's
approval, so there should be few of them.

## Decision

- **UI: Svelte 5** (runes) built by **Vite** into static files. React was rejected as
  heavier for a handful of screens; plain TypeScript would need a hand-built reactive layer.
- **Validation: Valibot.** Modular, tree-shakes to a small bundle, typed output. Zod was
  the alternative; Valibot is smaller on a phone.
- **API access: plain `fetch`** against `https://api.ynab.com/v1`, GET only, instead of
  the YNAB SDK. We use two endpoints, and a hand-written client makes it easy to prove
  that no code path can write.
- **Domain logic in framework-free TypeScript** under `src/lib/`, so it is unit-tested
  without a DOM. Components only render state.
- Tooling: pnpm, TypeScript `~6.0` (the newest that `typescript-eslint` supports), Vitest,
  Playwright (WebKit at iPhone viewports, Chromium desktop), ESLint `strictTypeChecked`,
  Prettier. Node is pinned in `.nvmrc`.

## Consequences

- Runtime dependencies are only `svelte` and `valibot`.
- Svelte's ecosystem is smaller than React's; we expect to build our own small components.
- We own the YNAB response schemas and must update them if the API changes.
