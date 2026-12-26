# ADR 0027: Send `no-transform` with the HTML pages

- Status: accepted
- Date: 2026-12-26

## Context

Cloudflare added two scripts to each HTML page of the live site. The scripts are not in this repo
([issue 130](https://github.com/JarenGarman/budget-balancer/issues/130)):

- the beacon of Web Analytics
- the script of JavaScript Detections, which finds bots. If it runs, it
  [sets the cookie `cf_clearance`](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/)
  [first-party].

The CSP blocked both scripts, so no script ran. But the CSP was the only control, and `privacy.html` says that
the app has no analytics and no cookies. Each blocked script also put an error in the console of the user.

On 2026-12-26 the owner turned off Web Analytics and Bot Fight Mode in the dashboard. These facts were
measured after that:

- The beacon was gone. The script of JavaScript Detections was still on each page.
- In the Cloudflare API, the setting `fight_mode` of the zone was `false`, but `enable_js` was still `true`.
- The live HTML had no `ETag`. Cloudflare
  [removes it](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/)
  when it adds this script [first-party].

## Decision

- **The HTML pages have `Cache-Control: public, max-age=0, must-revalidate, no-transform`.** The first three
  values are the default of Cloudflare. With `no-transform`, Cloudflare says that it adds neither
  [the beacon](https://developers.cloudflare.com/web-analytics/get-started/) nor
  [JavaScript Detections](https://developers.cloudflare.com/cache/concepts/cache-control/) [first-party].
- **The rule is on `/*` in `public/_headers`.** A deep link can have any path, so a list of the pages is not
  sufficient.
- **`/assets/*` does not have `no-transform`.** That value also
  [stops compression](https://developers.cloudflare.com/cache/concepts/cache-control/) [first-party], and the
  main script is 177 kB, or 58 kB with gzip. The rule
  [detaches the header](https://developers.cloudflare.com/workers/static-assets/headers/#detach-a-header) with
  `! Cache-Control`. This also removes the default of Cloudflare, so the rule then sets the default value.
- **`build/headers.ts` reads `! Name`.** Cloudflare applies the rules in the byte order of their patterns, and
  it merges rules that have the same pattern. Thus the reader refuses a file with patterns that are repeated or
  not in that order. It also refuses to detach a header that no earlier rule sets.
- **Web Analytics and Bot Fight Mode stay off.** `enable_js` was still on at the date of this ADR. If it stays
  on until the first deploy with this header, that deploy shows if `no-transform` works alone. Then it can also
  go off. `docs/deploy.md` lists the settings, with a check for scripts in the live HTML.

`wrangler dev` uses the asset code of Cloudflare. On 2026-12-26 it sent these headers for `/`, `/privacy`, a deep
link and a file in `/assets/`. It does not add scripts, so only the live site can show that they are gone.

## Alternatives

- **The dashboard only:** no header is then necessary. But a setting can change without a PR, and one setting
  did not turn off JavaScript Detections.
- **The CSP only:** it already blocks the scripts. But one change to the CSP can start them, and the errors stay
  in the console.
- **`no-transform` on all files:** it needs one rule and no `! Name`. But each new visitor then downloads
  approximately 119 kB more JavaScript.
- **A long cache time for `/assets/*`:** the names have a hash, and Cloudflare
  [gives this as an example](https://developers.cloudflare.com/workers/static-assets/headers/) [first-party]. But a
  file that does not exist gets the HTML of the app with status 200. A browser could then keep that HTML for a
  year.

## Consequences

- The HTML has no compression. `index.html` is 1.2 kB and not 0.6 kB. `privacy.html` is 7.9 kB and not 3.1 kB.
- Other functions of Cloudflare that change the HTML also stop, if they obey `no-transform`.
- A path in `/assets/` with no file gets the HTML without `no-transform`. No link goes there, and the CSP still
  applies.
- `vite preview` sends `no-cache` at `/`, `/privacy` and each deep link, because Vite sets that header itself. A
  unit test reads the header from `public/_headers`.
