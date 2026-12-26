# ADR 0024: A user guide in the repo, with images from a script

- Status: accepted
- Date: 2026-12-26

## Context

No page tells a YNAB user how to use the app. A guide needs images of the screens, and the screens change
often ([issue 122](https://github.com/JarenGarman/budget-balancer/issues/122)). The repo is public, so an
image must not show a real plan.

These facts were measured on 2026-12-26, on Linux with the browsers of Playwright 1.66:

- Two runs on one machine made the same 15 files, byte for byte.
- The 15 images are 3.9 MB in total.

## Decision

- **The guide is Markdown in `docs/guide/`.** People read it on GitHub. This change adds only the images.
  [Issue 123](https://github.com/JarenGarman/budget-balancer/issues/123) adds the text.
- **A script makes the images.** `pnpm guide:images` starts Playwright with its own configuration,
  `playwright.guide.config.ts`. The script in `tests/guide/` uses the app as a user does. The images of the
  tutorial show the sample plan of the app (ADR 0025), and the others use the e2e stand-in for YNAB. `pnpm e2e`
  does not run it.
- **The images show an invented household.** `src/lib/sample/sample-plan.json` is the plan as YNAB
  sends it, and `tests/fixtures/sample-household.ts` has the answers that the household gives in the app. A unit
  test expects each goal, and the split before and after the suggestions.
- **The images show a phone.** The project is the iPhone 17 in light mode. One image shows the main screen on
  a desktop computer.
- **Linux makes the images that the repo keeps.** Browsers draw differently on each system
  ([Playwright](https://playwright.dev/docs/test-snapshots) [first-party]). On any other system, the script
  writes to `test-results/guide-images/`, which git ignores.
- **The PR that changes a screen also changes its image.** If the guide shows that screen, the author runs the
  script and commits the new images.
- **CI runs the script but does not compare pixels.** Thus CI fails if a step of the guide does not work.

## Alternatives

- **A guide on the live site:** users then find it without GitHub. But the site has only static pages, so the
  guide needs a Markdown build or HTML by hand. Each page also needs the footer (ADR 0010).
- **Images made by hand:** no script is then necessary. But someone must enter the invented plan in YNAB, and
  must do all the steps again after each change of a screen. The images would soon be old, and one from a real
  plan could get into the repo.
- **CI compares the images:** it would find an old image. But an image from a different system can fail with no
  change in the app. The images would then have to come from CI.

## Consequences

- CI does not find an old image. The author and the reviewers must see that a screen changed.
- If a PR changes a label or a step that the script uses, CI fails until the script changes too.
- The `deploy` job needs the `check` job. Thus a failure of the script on `main` also stops a deploy.
- Git keeps each old version of an image. A change to all the screens adds approximately 4 MB.
- The images come from WebKit on Linux. Some controls, such as a checkbox, can look different on an iPhone.
- The plan is fixed in January 2027, with 6 months left for the vacation. For the images of the tutorial, the
  script sets the clock of the browser to that month. Thus the images do not change with the date.
