# ADR 0016: Lock GitHub Actions and update dependencies with Dependabot

- Status: accepted
- Date: 2026-12-12

## Context

The workflows used each action by its major tag, such as `actions/checkout@v7`. The owner of an
action can move a tag to different code. In the `deploy` job, only the last step gets the Cloudflare
token. But an earlier action in that job can change the files and tools that the last step uses. Thus
a changed action is a security risk.

pnpm packages were already locked, but version updates were manual. A lock without regular updates
keeps old code.

## Decision

- `gh actions-lock` writes `.github/workflows/actions.lock`, which records the commit of each action.
  GitHub runs the locked commit. The tool also changes each major tag to a full version tag.
- The `actions-lock` job in `ci.yml` runs `gh-actions-lock --verify`. It fails if the lockfile does
  not match the workflows.
- `.github/dependabot.yml` asks for weekly updates of the actions and the npm packages. Each
  ecosystem groups its minor and patch updates, because each merge deploys and `main` requires an
  up-to-date branch. A major update gets its own pull request, because it can need other changes.
  The Vitest packages are the exception: their versions must match, so their major updates share one.
- Dependabot ignores TypeScript 6.1 and later only until `typescript-eslint` supports a newer
  version. Then raise the limit in `dependabot.yml` or remove it.
- Dependabot ignores major versions of `@types/node`, which must match the Node version in `.nvmrc`.

Sources, read on 2026-12-12:
[workflow dependency lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles),
[`gh-actions-lock`](https://github.com/github/gh-actions-lock) and the
[Dependabot options](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference).

## Alternatives

- **A full commit SHA in each `uses:` line:** this also locks the action itself. It does not lock
  the actions that the action uses, and the workflows are harder to read.
- **One Dependabot pull request for each update:** each change is easier to judge alone. But each
  merge makes the other branches out of date, and each merge deploys.

## Consequences

- After a change to a `uses:` line, run `gh actions-lock` and commit the lockfile. Dependabot does
  this in its own pull requests.
- The lockfile does not cover reusable workflows from other repositories. Pin those to a full commit
  SHA.
- `gh-actions-lock` is at version 0.5. At first, `actions-lock` is not a required check, and `deploy`
  does not wait for it. A fault in the tool thus cannot stop a deploy. After it passes on five pull
  requests, add it to the ruleset on `main` and to the list of checks in README → Deploy.
- We found no evidence that Dependabot updates `.nvmrc`, `packageManager` or the agent skills.
  Update those by hand.
