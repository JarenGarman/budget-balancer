# Budget Balancer 50/30/20

Project rules. My global `~/.claude/CLAUDE.md` still applies. This file records the project
workflow, commands and the actions that need no go-ahead.

## Design documents

- Spec: `docs/design/spec.md`
- Plan: `docs/design/plan.md`
- `docs/design/` is an approved difference from the default `docs/superpowers/` location.
  Read both before starting a task.

### As-built notes

When a task's PR builds something the plan did not spell out, or builds it differently,
record it in the same PR:

- **Plan:** in the task's section of `docs/design/plan.md`, after its interfaces and before
  its steps, add one paragraph starting `_As built (PR #<n>):_`. An issue outside the plan
  (no task of its own) puts its note in the nearest task's section, starting
  `_As built (PR #<n>, issue #<m>):_`; do not add a section for it. Record only what a later
  task or reviewer needs and cannot get from the plan: new or changed signatures and exports,
  what throws and when, edge-case rules, and limits a later task must enforce (name that
  task). Do not restate the plan or walk through the code.
- **Spec:** if the change alters behaviour or a rule in `spec.md`, update that section too
  and say so in the note ("spec §5.3 updated to match").
- **ADR:** a choice between real alternatives goes in `docs/adr/`; link it from the note.
- **Later decisions:** add `_Decided <YYYY-MM-DD>:_` sentences to the same paragraph.
- Write or update the note after the review fixes, so it describes the code that merges.
- Before starting a task, read the as-built notes of every task that blocks it.

## Task tracking: GitHub Projects

All work is tracked on the **Budget Balancer** project board
(https://github.com/users/JarenGarman/projects/2), linked to
`JarenGarman/budget-balancer`. Issue #N is plan Task N. One task = one issue = one session
= one branch = one PR.

### 1. Pick a task

Take the highest-priority issue (P0 → P3, then lowest number) whose Status is `Todo`, that
has no assignee, and whose "blocked by" issues are all closed. If I named an issue, use that
one, but stop and tell me if it is still blocked.

```bash
gh project item-list 2 --owner JarenGarman --format json --limit 100 \
  --jq '.items[] | {n: .content.number, status, priority, assignees}'
gh api repos/JarenGarman/budget-balancer/issues/<N>/dependencies/blocked_by \
  --jq '.[] | {number, state}'
```

### 2. Start it: assign and mark In Progress

Do this before writing any code.

```bash
gh issue edit <N> --repo JarenGarman/budget-balancer --add-assignee @me
ITEM=$(gh project item-list 2 --owner JarenGarman --format json --limit 100 \
  --jq '.items[] | select(.content.number == <N>) | .id')
gh project item-edit --project-id PVT_kwHOCy3yoc4BuxeF --id "$ITEM" \
  --field-id PVTSSF_lAHOCy3yoc4BuxeFzhs0VH8 --single-select-option-id 47fc9ee4
```

Then create the branch named in the issue (`feat/<slug>`; Task 1 alone commits on `main`).

### 3. Open the PR, then stop for review

- The PR title is a Conventional Commits subject: `type: subject`, `type(scope): subject`, or
  `type!: subject` for a breaking change. Examples: `feat: add income calculator`,
  `fix: keep category groups that YNAB marks internal`. Types: `feat`, `fix`, `docs`, `style`,
  `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. The required `pr-title`
  check fails if the title does not match.
- The squash merge (section 5) uses the PR title as the commit subject and the PR description
  as the commit body. Write both for the history of `main`: the title says what changes, and
  the description says why.
- The PR description includes `Closes #<N>` and a "Lint bypasses" section. That section lists
  each bypass the PR adds (`eslint-disable`, `@ts-expect-error`, `svelte-ignore`, `prettier-ignore`
  and similar) with its reason, or says "none".
- Pushing to a feature branch and opening a PR need no go-ahead. Pushing to `main` and merging
  still do.
- When addressing PR review comments, reply in each comment's thread, then mark the thread
  resolved.
- Once the PR is open, stop. Do not review your own PR; the two reviews below run in other
  sessions.

### 4. Two independent reviews

Every PR gets two reviews, each in its **own fresh session**. Neither runs in the session
that wrote the code, and neither sees the other's results. Start both at the same time.
Starting them needs no go-ahead.

- **Review A (correctness and rule breaks):** run `/code-review high <PR#> --comment`.
  Findings are posted as inline PR comments.
- **Review B (tests, silent failures, types, comments):** check out the PR branch in a
  separate worktree, then run `/pr-review-toolkit:review-pr`. Post its summary as one PR
  comment with `gh pr comment <PR#> --body-file <file>`.
- **Optional, billed:** `/code-review ultra <PR#>` for high-risk PRs, such as OAuth (#5)
  and the suggestion engine (#8). It runs only when I trigger it.
- Reviewers do not push fixes. They only comment.
- Reviewers post every finding they verify, including pre-existing ones (marked as such), so
  the author session can open an issue for it. Do not keep a finding only in the session's report.
- **Exception:** skip both reviews when a PR changes only documentation (Markdown files
  such as this one, the README and ADRs). Say so in the PR description. A PR that also touches config, CI or
  source code is not docs-only.
- **Exception:** skip both reviews when a PR only updates dependency or CI/CD pipeline
  versions and changes no source or test code. That covers version numbers in `package.json`
  (dependencies and `packageManager`), `pnpm-lock.yaml`, `.nvmrc`, and the versions of actions
  used in `.github/workflows/`. Before taking an update, read its changelog or release notes
  for breaking changes. If an update needs any other change to keep working (source, tests or
  config), leave it out of the PR and open an issue for it (section 5). The PR description
  lists each update with its old and new version and says the reviews are skipped. A weekly
  routine opens these PRs; merging them still needs my go-ahead.

### 5. Address feedback, merge, mark Done

- The author session works through both reviews with `superpowers:receiving-code-review`.
  It verifies each finding before changing code, fixes the real ones test-first, and replies
  on the PR to any finding it rejects, with the reason.
- Re-run `pnpm check` and `pnpm e2e`, then push the fixes. Pushing them needs no go-ahead.
- Merge with a squash merge only, after I give the go-ahead. Each PR becomes one commit on
  `main`, so a PR holds one logical change. Before the merge, make sure that the title and
  description still match the code. Do not override the default commit message.

```bash
gh pr merge <PR#> --repo JarenGarman/budget-balancer --squash
```

- After the PR merges (or, for Task 1, after its commits are pushed to `main`), close the
  issue if it is still open and set Status to Done:

```bash
gh issue close <N> --repo JarenGarman/budget-balancer --reason completed
gh project item-edit --project-id PVT_kwHOCy3yoc4BuxeF --id "$ITEM" \
  --field-id PVTSSF_lAHOCy3yoc4BuxeFzhs0VH8 --single-select-option-id 98236657
```

- If a task is abandoned or handed back unfinished, set Status back to Todo
  (`--single-select-option-id f75ad846`), remove the assignee, and comment on the issue with
  what is done and what is left.
- If the work reveals a problem or task outside the current issue, open an issue for it
  right away; it needs no go-ahead. This includes a review finding the author leaves out as
  out of scope or pre-existing, and a known gap written into an as-built note or ADR. Do not
  leave it only in a review thread, a PR comment or a note. Write the issue like the existing
  ones (what was found and where, Priority, Branch, As-built note, Scope, Tests, Done when),
  link the comment it came from, and reply in that thread with the issue number. Add it to the
  board with a Priority and "blocked by" links.

### Board reference

| Item               | ID                                                            |
| ------------------ | ------------------------------------------------------------- |
| Project (number 2) | `PVT_kwHOCy3yoc4BuxeF`                                        |
| Status field       | `PVTSSF_lAHOCy3yoc4BuxeFzhs0VH8`                              |
| Status options     | Todo `f75ad846` · In Progress `47fc9ee4` · Done `98236657`    |
| Priority field     | `PVTSSF_lAHOCy3yoc4BuxeFzhs0VJs`                              |
| Priority options   | P0 `b5cd0668` · P1 `344b5816` · P2 `99304774` · P3 `e4ace37e` |

Add a "blocked by" link (needs the blocking issue's numeric `id`, not its number):

```bash
BLOCKER_ID=$(gh api repos/JarenGarman/budget-balancer/issues/<BLOCKER> --jq .id)
gh api -X POST repos/JarenGarman/budget-balancer/issues/<N>/dependencies/blocked_by \
  -F issue_id="$BLOCKER_ID"
```

### Cloud sessions (Claude Code on the web)

The cloud GitHub proxy refuses GraphQL. It also refuses REST paths outside
`repos/JarenGarman/budget-balancer/...`. So `gh issue`, `gh pr` and `gh project` fail, and
a cloud session cannot read or change the project board. Use these REST calls instead:

| Step                         | Cloud command                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Assign an issue (§2)         | `gh api -X POST repos/JarenGarman/budget-balancer/issues/<N>/assignees -f 'assignees[]=JarenGarman'`                      |
| Open a draft PR (§3)         | `gh api repos/JarenGarman/budget-balancer/pulls -f title=<t> -f head=<branch> -f base=main -F draft=true -F body=@<file>` |
| Change a PR title (§3)       | `gh api -X PATCH repos/JarenGarman/budget-balancer/pulls/<PR#> -f title=<t>`                                              |
| Post a PR comment (§4)       | `gh api repos/JarenGarman/budget-balancer/issues/<PR#>/comments -F body=@<file>`                                          |
| Resolve a review thread (§3) | `gh api -X POST repos/JarenGarman/budget-balancer/pulls/<PR#>/ccr/comments/<comment_id>/resolve`                          |
| Squash-merge a PR (§5)       | `gh api -X PUT repos/JarenGarman/budget-balancer/pulls/<PR#>/merge -f merge_method=squash`                                |
| Close an issue (§5)          | `gh api -X PATCH repos/JarenGarman/budget-balancer/issues/<N> -f state=closed -f state_reason=completed`                  |
| Open an issue (§5)           | `gh api repos/JarenGarman/budget-balancer/issues -f title=<t> -F body=@<file>`                                            |

The "blocked by" calls in §1 and the board reference already use REST and work unchanged.

Board steps in a cloud session:

- **Pick a task (§1):** the session cannot read Status or Priority. Use the issue I name. If I
  name none, ask me for one.
- **In Progress (§2):** the session cannot set it. Assign the issue, then tell me to set Status
  to In Progress.
- **Done (§5):** the board's built-in workflows "Item closed" and "Pull request merged" set
  Status to Done.
- **New issue (§5):** the board's built-in workflow "Auto-add to project" adds it. Add the
  "blocked by" links with the REST call above. Tell me the Priority to set.
- **Abandoned task (§5):** remove the assignee with
  `gh api -X DELETE repos/JarenGarman/budget-balancer/issues/<N>/assignees -f 'assignees[]=JarenGarman'`,
  comment on the issue, and tell me to set Status back to Todo.
- **Branch:** use the branch the cloud session names, not `feat/<slug>`.

## Commands

Node version is pinned in `.nvmrc` (run `nvm use` first); pnpm 12 via `packageManager`.

```bash
pnpm install --frozen-lockfile
pnpm dev                 # Vite dev server, http://localhost:5173/
pnpm test                # Vitest unit tests
pnpm coverage            # Vitest with v8 coverage, 80% line floor
pnpm e2e                 # Playwright (webkit-iphone-17, webkit-iphone-17-pro-max, chromium-desktop)
pnpm check               # typecheck, svelte-check, lint, format:check, coverage, build
pnpm audit --audit-level=high
pnpm licenses list
```

First e2e run on a machine: `pnpm exec playwright install webkit chromium`.

Agent skills are committed in `.agents/skills/`, with symlinks in `.claude/skills/`, so cloud
sessions get them too. Manage them at project scope (no `-g`) and commit the result:

```bash
npx skills add <owner/repo> -s <skill> -a codex claude-code -y
npx skills update -p -y
```

`-a codex claude-code` keeps the files in `.agents/skills/` with Claude Code symlinks;
`-a claude-code` alone copies them into `.claude/skills/` instead. `update` skips the two
uizze.sh skills (ios-design, ui-taste); refresh them with
`npx skills add https://uizze.sh/ -s ios-design ui-taste -a codex claude-code -y`.

## Actions that need no go-ahead

These override the Claude Code default of asking before a commit or push.

- Pushing to any branch other than `main`.
- Opening a PR.
- Starting the two reviews and pushing review fixes.
- Opening an issue for an out-of-scope discovery (section 5).

Pushing to `main` and merging still need my go-ahead.

`pnpm check` also runs `svelte-check`. e2e runs separately (`pnpm e2e`) and in CI.
