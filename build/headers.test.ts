import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { headersFor, headersMiddleware, parseHeaders } from './headers.ts';

describe('parseHeaders', () => {
  it('reads each path pattern and its indented headers, skipping comments and blank lines', () => {
    const text = [
      '# Security headers',
      '/*',
      '  Content-Security-Policy: default-src ' + "'self'",
      '  X-Content-Type-Options: nosniff',
      '',
      '/assets/*',
      '\tCache-Control: public, max-age=31536000, immutable',
    ].join('\n');

    expect(parseHeaders(text)).toEqual([
      {
        pattern: '/*',
        detached: [],
        headers: [
          ['Content-Security-Policy', "default-src 'self'"],
          ['X-Content-Type-Options', 'nosniff'],
        ],
      },
      {
        pattern: '/assets/*',
        detached: [],
        headers: [['Cache-Control', 'public, max-age=31536000, immutable']],
      },
    ]);
  });

  it('keeps a colon inside a header value', () => {
    expect(parseHeaders('/*\n  Link: <https://example.com/>; rel=preconnect')).toEqual([
      {
        pattern: '/*',
        detached: [],
        headers: [['Link', '<https://example.com/>; rel=preconnect']],
      },
    ]);
  });

  it('reads "! Name" as a header to detach', () => {
    const text = '/*\n  A: 1\n  B: 2\n/assets/*\n  ! A\n  ! b\n  C: 3';
    expect(parseHeaders(text)[1]).toEqual({
      pattern: '/assets/*',
      detached: ['A', 'b'],
      headers: [['C', '3']],
    });
  });

  it('rejects a detach of a header that no earlier rule sets', () => {
    // Cloudflare would remove its own header, but the preview server would still send one.
    const message = 'line 2: no earlier rule sets "ETag"';
    expect(() => parseHeaders('/*\n  ! ETag\n  ETag: 1')).toThrow(message);
  });

  it('rejects a detach line that Cloudflare refuses', () => {
    const message = 'line 2: expected "! Name"';
    expect(() => parseHeaders('/*\n  !X-Test')).toThrow(message);
    expect(() => parseHeaders('/*\n  !  X-Test')).toThrow(message);
    expect(() => parseHeaders('/*\n  ! X-Test: 1')).toThrow(message);
    expect(() => parseHeaders('/*\n  !')).toThrow(message);
  });

  it('rejects patterns out of byte order or repeated, because Cloudflare sorts and merges them', () => {
    const message = 'line 3: each pattern must sort after the one before it';
    expect(() => parseHeaders('/assets/*\n  A: 1\n/*\n  A: 2')).toThrow(message);
    expect(() => parseHeaders('/*\n  A: 1\n/*\n  ! A')).toThrow(message);
    // Bytes, not letters: "B" sorts before "a".
    expect(() => parseHeaders('/a\n  A: 1\n/B\n  A: 2')).toThrow(message);
    expect(() => parseHeaders('/*\n/b\n/a')).toThrow(message);
  });

  it('rejects a pattern that Cloudflare changes before it sorts and merges', () => {
    const message = 'line 1: only ASCII paths with no "?" or "#"';
    expect(() => parseHeaders('/a?x\n  A: 1')).toThrow(message);
    expect(() => parseHeaders('/a#x\n  A: 1')).toThrow(message);
    expect(() => parseHeaders('/é\n  A: 1')).toThrow(message);
  });

  it('rejects a header before any path pattern', () => {
    expect(() => parseHeaders('  X-Content-Type-Options: nosniff')).toThrow(
      'line 1: a header before any path pattern',
    );
  });

  it('rejects an indented line with no header name or value', () => {
    expect(() => parseHeaders('/*\n  nosniff')).toThrow('line 2: expected "Name: value"');
    expect(() => parseHeaders('/*\n  X-Test:')).toThrow('line 2: expected "Name: value"');
    // Not an HTTP token, so Node would refuse it on the first request, with no line number.
    expect(() => parseHeaders('/*\n  X(Test): 1')).toThrow('line 2: expected "Name: value"');
  });

  it('rejects a file past the limits Cloudflare would partly ignore', () => {
    const longLine = `/*\n  X-Long: ${'a'.repeat(2000)}`;
    expect(() => parseHeaders(longLine)).toThrow('line 2: longer than 2,000 characters');
    const rules = Array.from(
      { length: 101 },
      (_, i) => `/r${String(i).padStart(3, '0')}\n  X-Rule: ${String(i)}`,
    );
    expect(() => parseHeaders(rules.join('\n'))).toThrow('line 201: more than 100 rules');
    expect(parseHeaders(rules.slice(0, 100).join('\n'))).toHaveLength(100);
  });

  it('rejects syntax the preview server does not imitate, so it never differs from Cloudflare', () => {
    expect(() => parseHeaders('/:name\n  X-Test: 1')).toThrow('line 1: placeholders');
    expect(() => parseHeaders('https://example.com/*\n  X-Test: 1')).toThrow(
      'line 1: only paths starting with "/"',
    );
  });
});

describe('headersFor', () => {
  const rules = parseHeaders(
    ['/*', '  A: all', '/assets/*', '  B: assets', '/index.html', '  C: index'].join('\n'),
  );

  it('applies every matching rule in file order', () => {
    expect(headersFor(rules, '/assets/app.js')).toEqual([
      ['A', 'all'],
      ['B', 'assets'],
    ]);
    expect(headersFor(rules, '/index.html')).toEqual([
      ['A', 'all'],
      ['C', 'index'],
    ]);
  });

  it('matches the whole path, ignoring the query string', () => {
    expect(headersFor(rules, '/index.html?x=1')).toEqual([
      ['A', 'all'],
      ['C', 'index'],
    ]);
    expect(headersFor(rules, '/index.html.bak')).toEqual([['A', 'all']]);
  });

  it('joins a header set by more than one matching rule with a comma, as Cloudflare does', () => {
    const repeated = parseHeaders(
      ['/*', '  Cache-Control: no-cache', '/assets/*', '  cache-control: max-age=60'].join('\n'),
    );
    expect(headersFor(repeated, '/assets/a.js')).toEqual([
      ['Cache-Control', 'no-cache, max-age=60'],
    ]);
  });

  it('detaches a header that an earlier rule set, then sets the new value alone', () => {
    const detached = parseHeaders(
      [
        '/*',
        '  Cache-Control: no-cache',
        '  A: all',
        '/assets/*',
        // Cloudflare detaches first, wherever the line stands in its rule.
        '  Cache-Control: max-age=60',
        '  ! cache-control',
      ].join('\n'),
    );
    expect(headersFor(detached, '/assets/a.js')).toEqual([
      ['A', 'all'],
      ['Cache-Control', 'max-age=60'],
    ]);
    expect(headersFor(detached, '/')).toEqual([
      ['Cache-Control', 'no-cache'],
      ['A', 'all'],
    ]);
  });

  it('treats regular expression characters in a pattern literally', () => {
    const dotted = parseHeaders('/a.b\n  D: dot');
    expect(headersFor(dotted, '/a.b')).toEqual([['D', 'dot']]);
    expect(headersFor(dotted, '/axb')).toEqual([]);
  });
});

describe('headersMiddleware', () => {
  it('sets the matching headers on each response, then passes it on', () => {
    const middleware = headersMiddleware(parseHeaders('/*\n  X-Content-Type-Options: nosniff\n'));
    const setHeader = vi.fn();
    const next = vi.fn();
    middleware({ url: '/' }, { setHeader }, next);

    expect(setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(next).toHaveBeenCalledOnce();
  });

  it('does not serve the _headers file itself: Cloudflare serves the app there instead', () => {
    const middleware = headersMiddleware(parseHeaders('/*\n  X-Test: 1'));
    const req = { url: '/_headers?x=1' };
    middleware(req, { setHeader: vi.fn() }, vi.fn());
    expect(req.url).toBe('/');
  });

  it('treats a request with no URL as the root path', () => {
    const middleware = headersMiddleware(parseHeaders('/\n  X-Root: yes'));
    const setHeader = vi.fn();
    middleware({}, { setHeader }, vi.fn());
    expect(setHeader).toHaveBeenCalledWith('X-Root', 'yes');
  });
});

describe('public/_headers', () => {
  const rules = parseHeaders(readFileSync(join(process.cwd(), 'public/_headers'), 'utf8'));
  const header = (path: string, name: string) =>
    headersFor(rules, path).find(([key]) => key.toLowerCase() === name)?.[1];

  it.each(['/', '/index.html', '/privacy', '/privacy.html', '/any/path'])(
    'tells Cloudflare not to add scripts to the HTML at %s',
    (path) => {
      expect(header(path, 'cache-control')).toBe(
        'public, max-age=0, must-revalidate, no-transform',
      );
    },
  );

  it('lets Cloudflare compress the built assets, which keep the default Cache-Control', () => {
    expect(header('/assets/main-CVHEXmJ_.js', 'cache-control')).toBe(
      'public, max-age=0, must-revalidate',
    );
  });

  it('sends the same security headers with the assets as with the HTML', () => {
    for (const name of ['content-security-policy', 'referrer-policy', 'x-content-type-options']) {
      expect(header('/', name)).toBeDefined();
      expect(header('/assets/main-CVHEXmJ_.js', name)).toBe(header('/', name));
    }
  });
});
