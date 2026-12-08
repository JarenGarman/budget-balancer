import { describe, expect, it, vi } from 'vitest';
import { headersFor, headersMiddleware, parseHeaders } from './headers';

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

  it('treats a request with no URL as the root path', () => {
    const middleware = headersMiddleware(parseHeaders('/\n  X-Root: yes'));
    const setHeader = vi.fn();
    middleware({}, { setHeader }, vi.fn());
    expect(setHeader).toHaveBeenCalledWith('X-Root', 'yes');
  });
});
