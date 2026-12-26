# Budget Balancer 50/30/20

A static, read-only companion app for YNAB. Svelte 5, TypeScript, Vite, Valibot, Cloudflare
Workers static assets.

**A merge to `main` deploys to production** (https://budget.garman.one/, ADR 0011). Documentation
changes deploy too.

## Workflow

Use the `issue-workflow` skill of the `productivity-skills` plugin. Load it before you pick an
issue, open a PR, start or answer a review, or merge. It holds the steps and the `gh` commands, with
the REST calls for cloud sessions.

These rules always apply:

- All work is tracked in GitHub issues. One issue = one session = one branch = one PR.
  Dependabot PRs are the exception. A Dependabot PR needs no issue, no `Closes #<N>` and no "Lint
  bypasses" section.
- The PR title is a Conventional Commits subject. The `pr-title` check requires it.
- The PR description includes `Closes #<N>` and a "Lint bypasses" section. That section lists each
  bypass that the PR adds, with its reason, or says "none".
- Each PR gets two independent reviews in fresh sessions, as the global rules describe. The global
  rules and the skill list the exceptions. Here, a documentation-only PR changes only Markdown
  files.
- Run `pnpm check` and `pnpm e2e` before you open a PR, and again after review fixes. If you cannot
  run `pnpm e2e`, say so in the PR description. CI runs it.
- If a PR changes a screen that the user guide shows, run `pnpm guide:images` on Linux and commit the new
  images in that PR (ADR 0024). CI does not find old images.
- Use squash merges only.
- After a merge, make sure that the `deploy` job on `main` passed.

No go-ahead is needed to:

- push to a branch other than `main`
- open a PR
- start the two reviews, or push review fixes
- open a follow-up issue when the global rules allow it.

Ask me before you push to `main`, merge, deploy, force-push, rewrite history, delete data or add a
runtime dependency.

## Standards

My global rules are in `~/.claude/CLAUDE.md` and `~/.claude/rules/`. A cloud session has them only if
the setup script of its environment installs them, so the essential rules are here:

- Write a failing test first, for each behaviour change and each bug fix.
- Do not delete, skip or weaken a test to get a pass.
- Keep line coverage at 80% or higher.
- Do not use `any`, unchecked casts or `@ts-ignore` without a comment that gives the reason.
- Use the narrowest lint bypass: `// eslint-disable-next-line <rule> -- <reason>`.
- Use structured logs and typed errors. Never hide a failure.
- Commit lockfiles: `pnpm-lock.yaml` and `.github/workflows/actions.lock`. Do not edit them by hand.
- Never commit a secret. Never log a token, an amount or other user data.
- Meet WCAG 2.2 AA.

## Code map

- `src/main.ts`: entry point. It connects storage, the YNAB client and the store.
- `src/lib/domain/`: pure logic for goals, income, split, suggestions and changes. No Svelte, no I/O.
- `src/lib/ynab/`: GET-only API client and Valibot schemas.
- `src/lib/auth/`: OAuth implicit grant, read-only scope.
- `src/lib/sample/`: the sample plan, with a store of its own in memory (ADR 0025).
- `src/lib/setup/`: the saved setup: schema, `localStorage`, share links and files.
- `src/lib/state/app.svelte.ts`: the runes store. Components show its state. The open sample has a second
  one.
- `src/components/`: Svelte UI.
- `tests/e2e/`: Playwright specs. `tests/fixtures/` holds the YNAB responses.
- `tests/guide/`: the Playwright script that makes the images in `docs/guide/images/`.
- `public/_headers`: CSP and security headers. `pnpm preview` and the e2e tests also use them.

Unit tests are next to their source, as `*.test.ts`.

## Code rules

- Money is whole milliunits, typed `Milli`. App code makes one only with `milli()` (ADR 0015).
- The YNAB client sends only GET requests. Contact no host other than `api.ynab.com`.
- Log only through `src/lib/log.ts`. Add a new event or field to its allowlist (ADR 0014).
- The CSP blocks inline `style=""` attributes and outside fonts.
- Colours come from the tokens in `src/app.css` (ADR 0013).
- The footer in `index.html` and `privacy.html` must stay identical (ADR 0010).
- If you change what the app stores or reads, update spec §5.11 and `privacy.html`.

## Design documents

- `docs/design/spec.md`: current behaviour. Read the sections that your change touches. If you
  change behaviour, update the spec in the same PR.
- `docs/adr/`: decisions. Record a choice between real alternatives as a new ADR.
- `docs/guide/`: the user guide. If you change a label, a step or a calculation that it gives, update the page in
  the same PR.
- `docs/deploy.md`: how to set up and do a deploy.
- `docs/design/plan.md`, `docs/design/2026-12-09-visual-design-plan.md`,
  `docs/design/2026-12-23-sort-and-rank-design.md` and `docs/design/2026-12-23-sort-and-rank-plan.md`:
  archives of finished work. Do not add to them. Before you change a module, search `plan.md` for its
  name: the "As built" notes record edge cases and limits.

Put other notes that a later reader needs in the PR description. It becomes the commit body.

## Commands

The default `node` may be an older version. Run `nvm use` in each new shell (version in `.nvmrc`).

```bash
pnpm install --frozen-lockfile
pnpm dev                                   # http://localhost:5173/
pnpm vitest run src/lib/money.test.ts      # one unit test file
pnpm test                                  # all unit tests
pnpm exec playwright test tests/e2e/share.spec.ts --project=chromium-desktop  # one e2e file
pnpm e2e                                   # all e2e tests, on 3 browser projects
pnpm guide:images                          # the images of the user guide
pnpm check                                 # types, svelte-check, lint, format, coverage, build
pnpm audit --audit-level=high              # when dependencies change
pnpm licenses list                         # when dependencies change
gh actions-lock                            # when a workflow's `uses:` line changes
```

- Before the first e2e run on a machine: `pnpm exec playwright install webkit chromium`.
- `pnpm check` does not run the e2e tests or `pnpm guide:images`. CI runs all three.
- `gh actions-lock` needs an extension: `gh extension install github/gh-actions-lock`. If it is
  missing, ask me before you install it.
- Dependabot opens weekly update PRs (ADR 0016). Update `.nvmrc` and `packageManager` by hand.
- If `gh` fails with `x509: OSStatus -26276`, the local sandbox caused it. Run `gh` outside the
  sandbox.

## Agent skills

The repo has no agent skills. Claude Code sessions get them from two plugins in my `jaren-skills`
marketplace (`JarenGarman/claude-plugins`): `web-dev-skills` and `productivity-skills`. Install both
from that marketplace. The repo cannot turn them on, because `.gitignore` ignores all of `.claude/`.
Add or change a skill in the marketplace repo. Codex does not read that marketplace.
