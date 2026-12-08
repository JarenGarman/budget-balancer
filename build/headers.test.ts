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
        headers: [
          ['Content-Security-Policy', "default-src 'self'"],
          ['X-Content-Type-Options', 'nosniff'],
        ],
      },
      {
        pattern: '/assets/*',
        headers: [['Cache-Control', 'public, max-age=31536000, immutable']],
      },
    ]);
  });

  it('keeps a colon inside a header value', () => {
    expect(parseHeaders('/*\n  Link: <https://example.com/>; rel=preconnect')).toEqual([
      { pattern: '/*', headers: [['Link', '<https://example.com/>; rel=preconnect']] },
    ]);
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
    const rules = Array.from({ length: 101 }, (_, i) => `/r${String(i)}\n  X-Rule: ${String(i)}`);
    expect(() => parseHeaders(rules.join('\n'))).toThrow('line 201: more than 100 rules');
    expect(parseHeaders(rules.slice(0, 100).join('\n'))).toHaveLength(100);
  });

  it('rejects syntax the preview server does not imitate, so it never differs from Cloudflare', () => {
    expect(() => parseHeaders('/*\n  ! X-Test')).toThrow('line 2: detaching headers');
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
