/**
 * Reads Cloudflare's `_headers` file so `vite preview` (and so every e2e test) serves the same
 * security headers as production. It imitates only the syntax this project uses and throws on the
 * rest, so the preview can never quietly differ from what Cloudflare applies.
 * See https://developers.cloudflare.com/workers/static-assets/headers/.
 *
 * The one exception is `Cache-Control` at `/`, `/privacy` and each deep link. There, Vite sends
 * `no-cache` after this middleware. build/headers.test.ts tests that header from `public/_headers`.
 */
import type { Plugin } from 'vite';

/** Cloudflare's limits on a `_headers` file. */
export const MAX_RULES = 100;
export const MAX_LINE_LENGTH = 2000;

/** A header name and value. */
export type Header = readonly [name: string, value: string];

/**
 * One rule: a path pattern (`*` matches anything), the names of the headers from earlier rules that
 * it detaches, and the headers its responses get.
 */
export interface HeaderRule {
  readonly pattern: string;
  readonly detached: readonly string[];
  readonly headers: readonly Header[];
}

/** An HTTP field name (RFC 9110 token). */
const TOKEN = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";

/**
 * Parses a `_headers` file: a path pattern on its own line, then indented `Name: value` lines and
 * `! Name` lines, which detach a header. Lines starting with `#` and blank lines are ignored.
 *
 * @throws {SyntaxError} naming the line, for:
 * - a header before any pattern, or a line that is neither `Name: value` nor `! Name`
 * - a pattern that is not a path, or that has a placeholder such as `:name`
 * - a pattern with `?`, `#` or a character that is not ASCII: Cloudflare removes or encodes these
 * - a pattern that is repeated or not in byte order: Cloudflare merges and sorts the rules
 * - a detached header that no earlier rule sets: the preview cannot remove one that Vite adds
 * - a file past {@link MAX_RULES} or {@link MAX_LINE_LENGTH}: Cloudflare would ignore the excess.
 */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: { pattern: string; detached: string[]; headers: Header[] }[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const fail = (message: string): never => {
      throw new SyntaxError(`_headers line ${String(index + 1)}: ${message}`);
    };
    if (raw.length > MAX_LINE_LENGTH) return fail('longer than 2,000 characters');
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;

    if (!/^\s/.test(raw)) {
      if (!line.startsWith('/')) return fail('only paths starting with "/" are supported');
      if (/:\w/.test(line)) return fail('placeholders are not supported');
      if (/[?#]|[^!-~]/.test(line))
        return fail('only ASCII paths with no "?" or "#" are supported');
      if (rules.length === MAX_RULES) return fail('more than 100 rules');
      const previous = rules.at(-1);
      if (previous !== undefined && line <= previous.pattern) {
        return fail('each pattern must sort after the one before it');
      }
      rules.push({ pattern: line, detached: [], headers: [] });
      return;
    }

    const rule = rules.at(-1) ?? fail('a header before any path pattern');
    if (line.startsWith('!')) {
      const name = new RegExp(`^! (${TOKEN})$`).exec(line)?.[1];
      if (name === undefined) return fail('expected "! Name"');
      const isSet = rules
        .slice(0, -1)
        .some(({ headers }) => headers.some(([set]) => set.toLowerCase() === name.toLowerCase()));
      if (!isSet) return fail(`no earlier rule sets "${name}"`);
      rule.detached.push(name);
      return;
    }
    const match = new RegExp(`^(${TOKEN}):\\s*(\\S.*)$`).exec(line);
    if (match?.[1] === undefined || match[2] === undefined) return fail('expected "Name: value"');
    rule.headers.push([match[1], match[2]]);
  });
  return rules;
}

function matches(pattern: string, path: string): boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}$`).test(path);
}

function pathOf(url: string): string {
  return url.split('?')[0] ?? url;
}

/**
 * The headers for a request URL: those of every matching rule, in file order. Each rule first
 * removes the headers that it detaches, then adds its own. A header that more than one rule sets
 * (names compared without case) is sent once, its values joined with `, `, as Cloudflare does; it
 * keeps the name as first written.
 */
export function headersFor(rules: readonly HeaderRule[], url: string): Header[] {
  const path = pathOf(url);
  const merged = new Map<string, [string, string]>();
  for (const rule of rules.filter(({ pattern }) => matches(pattern, path))) {
    for (const name of rule.detached) merged.delete(name.toLowerCase());
    for (const [name, value] of rule.headers) {
      const key = name.toLowerCase();
      const seen = merged.get(key);
      merged.set(key, seen === undefined ? [name, value] : [seen[0], `${seen[1]}, ${value}`]);
    }
  }
  return [...merged.values()];
}

/**
 * Connect middleware that sets each response's headers from `rules`. Cloudflare reads `_headers`
 * and does not serve it, so a request for it gets the app (as any path does) instead.
 */
export function headersMiddleware(rules: readonly HeaderRule[]) {
  return (
    req: { url?: string },
    res: { setHeader: (name: string, value: string) => void },
    next: () => void,
  ): void => {
    if (pathOf(req.url ?? '/') === '/_headers') req.url = '/';
    for (const [name, value] of headersFor(rules, req.url ?? '/')) res.setHeader(name, value);
    next();
  };
}

/**
 * A Vite plugin that serves the headers in `text` (a `_headers` file) from `vite preview`.
 *
 * @throws {SyntaxError} from {@link parseHeaders}, when Vite loads its config.
 */
export function previewHeaders(text: string): Plugin {
  const middleware = headersMiddleware(parseHeaders(text));
  return {
    name: 'cloudflare-headers-preview',
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
