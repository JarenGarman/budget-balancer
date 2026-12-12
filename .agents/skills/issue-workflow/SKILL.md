---
name: issue-workflow
description: Budget Balancer's GitHub workflow - pick and start an issue, open a PR, run the two independent reviews, answer review comments, merge, and open follow-up issues. Use before any of these steps in this repository, in local and cloud sessions.
---

# Issue workflow

GitHub issues are the source of truth. The "Budget Balancer" project board is an optional view. Do
not read or update it.

| State       | Meaning                     |
| ----------- | --------------------------- |
| Todo        | open, no assignee           |
| In progress | open, with an assignee      |
| Done        | closed                      |
| Priority    | label `priority:P0` to `P3` |

In a cloud session, `gh issue` and `gh pr` fail. Use the calls in [Cloud sessions](#cloud-sessions).

## 1. Pick an issue

If I named an issue, use it. Otherwise take the Todo issue with the highest priority, then the
lowest number. Do not take an issue that an open issue blocks. If I named a blocked issue, stop and
tell me.

```bash
gh issue list --repo JarenGarman/budget-balancer --search "no:assignee" --limit 100 \
  --json number,title,labels \
  --jq 'map({n: .number, p: ([.labels[].name | select(startswith("priority:"))][0] // "none"), title}) | sort_by(.p, .n)[]'
gh api repos/JarenGarman/budget-balancer/issues/<N>/dependencies/blocked_by \
  --jq '.[] | {number, state}'
```

## 2. Start it

Before you write code, assign the issue. Then create the branch that the issue names. In a cloud
session, use the branch that the session names.

```bash
gh issue edit <N> --repo JarenGarman/budget-balancer --add-assignee @me
```

## 3. Open the PR, then stop

- Run `pnpm check` and `pnpm e2e` first.
- The title says what changes. The description says why. The squash merge uses both as the commit
  message on `main`.
- Include `Closes #<N>` and the "Lint bypasses" section.
- When the PR is open, stop. Do not review your own PR.

## 4. Two independent reviews

Start both at the same time, each in its own fresh session. Neither session sees the other's
results.

- **Review A (correctness and rule breaks):** run `/code-review high <PR#> --comment`.
- **Review B (tests, silent failures, types, comments):** check out the PR branch in a separate
  worktree. Run `/pr-review-toolkit:review-pr`. Post the summary with
  `gh pr comment <PR#> --body-file <file>`. Run this review locally: a cloud session may not have
  the plugin.
- **Optional, billed:** `/code-review ultra <PR#>` for high-risk PRs. Only I start it.

Reviewers post each finding that they verify. They mark a finding that is older than the PR as
pre-existing. They do not push fixes.

Skip both reviews only for these PRs, and say so in the description:

- **Documentation only:** the PR changes only Markdown files.
- **Versions only:** the PR changes only dependency, `packageManager`, `.nvmrc`, lockfile or GitHub
  action versions. Read the release notes of each update for breaking changes. List each old and new
  version. If an update needs another change to work, leave it out and open an issue for it.

### Dependabot PRs

A Dependabot PR needs no issue, no `Closes #<N>` and no "Lint bypasses" section. If it changes only
versions, it also needs no reviews. Before you ask me to merge it:

- Read the release notes of each update for breaking changes.
- Make sure that all checks pass, including `actions-lock`, which is not a required check yet.
- If an update needs another change to work, open an issue for it and tell me.

## 5. Answer the reviews

- Use `superpowers:receiving-code-review` if it is available. Check each finding before you change
  code.
- Fix the real findings, test first. Run `pnpm check` and `pnpm e2e` again, then push.
- Reply in each comment's thread, then resolve the thread. If you reject a finding, give the reason.

## 6. Merge

Merge only after I give the go-ahead. **The merge deploys to production.**

- Make sure that the title and the description still match the code.
- The branch must be up to date with `main`. If it is not, run `gh pr update-branch <PR#>` and wait
  for the checks.
- Do not change the default commit message.

```bash
gh pr merge <PR#> --repo JarenGarman/budget-balancer --squash
```

`Closes #<N>` closes the issue. Check that it did, and that the `deploy` job on `main` passed.

## Follow-up issues

Open an issue for a problem outside the current one only if it is one of these:

- wrong behaviour that a user can meet
- a security or privacy risk
- a loss of data
- a dependency update that needs other changes.

For any other finding, write the reason in the review thread and stop there. If you are not sure,
ask me.

Write what you found and where, then **Branch**, **Scope**, **Tests** and **Done when**. Link the
comment that it came from. Reply in that thread with the issue number.

```bash
gh issue create --repo JarenGarman/budget-balancer --title "<t>" --body-file <file> \
  --label priority:P<0-3>
```

Add a "blocked by" link with the blocking issue's numeric `id`, not its number:

```bash
BLOCKER_ID=$(gh api repos/JarenGarman/budget-balancer/issues/<BLOCKER> --jq .id)
gh api -X POST repos/JarenGarman/budget-balancer/issues/<N>/dependencies/blocked_by \
  -F issue_id="$BLOCKER_ID"
```

If you stop before an issue is done, remove the assignee. Then comment with what is done and what is
left.

## Cloud sessions

The cloud GitHub proxy refuses GraphQL, and REST paths outside this repository. In this table, `$R`
is `repos/JarenGarman/budget-balancer`.

| Step                    | Command                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| List open issues        | `gh api "$R/issues?state=open&assignee=none&per_page=100"` (leave out items with `pull_request`) |
| Assign                  | `gh api -X POST $R/issues/<N>/assignees -f 'assignees[]=JarenGarman'`                            |
| Remove the assignee     | `gh api -X DELETE $R/issues/<N>/assignees -f 'assignees[]=JarenGarman'`                          |
| Open an issue           | `gh api $R/issues -f title=<t> -F body=@<file> -f 'labels[]=priority:P<0-3>'`                    |
| Open a draft PR         | `gh api $R/pulls -f title=<t> -f head=<branch> -f base=main -F draft=true -F body=@<file>`       |
| Change a PR title       | `gh api -X PATCH $R/pulls/<PR#> -f title=<t>`                                                    |
| Comment on an issue, PR | `gh api $R/issues/<N>/comments -F body=@<file>`                                                  |
| Resolve a thread        | `gh api -X POST $R/pulls/<PR#>/ccr/comments/<comment_id>/resolve`                                |
| Update a PR branch      | `gh api -X PUT $R/pulls/<PR#>/update-branch`                                                     |
| Squash merge            | `gh api -X PUT $R/pulls/<PR#>/merge -f merge_method=squash`                                      |
| Close an issue          | `gh api -X PATCH $R/issues/<N> -f state=closed -f state_reason=completed`                        |
