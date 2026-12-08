/**
 * Reads Cloudflare's `_headers` file so `vite preview` (and so every e2e test) serves the same
 * security headers as production. It imitates only the syntax this project uses and throws on the
 * rest, so the preview can never quietly differ from what Cloudflare applies.
 * See https://developers.cloudflare.com/workers/static-assets/headers/.
 */
import type { Plugin } from 'vite';

/** A header name and value. */
export type Header = readonly [name: string, value: string];

/** One rule: a path pattern (`*` matches anything) and the headers its responses get. */
export interface HeaderRule {
  pattern: string;
  headers: Header[];
}

/**
 * Parses a `_headers` file: a path pattern on its own line, then indented `Name: value` lines.
 * Lines starting with `#` and blank lines are ignored.
 *
 * @throws {SyntaxError} naming the line, for a header before any pattern, a line that is not
 * `Name: value`, or syntax not imitated here: detaching (`! Name`), placeholders (`:name`) and
 * patterns that are not paths.
 */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const fail = (message: string): never => {
      throw new SyntaxError(`_headers line ${String(index + 1)}: ${message}`);
    };
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;

    if (!/^\s/.test(raw)) {
      if (!line.startsWith('/')) fail('only paths starting with "/" are supported');
      if (/:\w/.test(line)) fail('placeholders are not supported');
      rules.push({ pattern: line, headers: [] });
      return;
    }

    const rule = rules.at(-1) ?? fail('a header before any path pattern');
    if (line.startsWith('!')) fail('detaching headers is not supported');
    const match = /^([^:\s]+):\s*(\S.*)$/.exec(line);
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

/** The headers for a request URL: those of every matching rule, in file order. */
export function headersFor(rules: readonly HeaderRule[], url: string): Header[] {
  const path = url.split('?')[0] ?? url;
  return rules.filter((rule) => matches(rule.pattern, path)).flatMap((rule) => rule.headers);
}

/** Connect middleware that sets each response's headers from `rules`. */
export function headersMiddleware(rules: readonly HeaderRule[]) {
  return (
    req: { url?: string },
    res: { setHeader: (name: string, value: string) => void },
    next: () => void,
  ): void => {
    for (const [name, value] of headersFor(rules, req.url ?? '/')) res.setHeader(name, value);
    next();
  };
}

/** A Vite plugin that serves the headers in `text` (a `_headers` file) from `vite preview`. */
export function previewHeaders(text: string): Plugin {
  const middleware = headersMiddleware(parseHeaders(text));
  return {
    name: 'cloudflare-headers-preview',
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
