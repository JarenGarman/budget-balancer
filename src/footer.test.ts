/**
 * The footer is static HTML in both page entries (ADR 0010), so it shows on every screen, before
 * and without the app's script. These checks keep the two copies identical and YNAB's required
 * attribution word for word (YNAB API Terms of Service, "Attribution & Intellectual Property").
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** YNAB's required text, verbatim, one entry per paragraph. */
const ATTRIBUTION = [
  'We are not affiliated, associated, or in any way officially connected with YNAB or any of its ' +
    'subsidiaries or affiliates. The official YNAB website can be found at https://www.ynab.com.',
  'The names YNAB and You Need A Budget, as well as related names, tradenames, marks, ' +
    'trademarks, emblems, and images are registered trademarks of YNAB.',
];

const PAGES = ['index.html', 'privacy.html'] as const;

/**
 * The page's one `<footer>`, parsed from the entry file. Vitest runs from the project root, where
 * the entry files are (no `root` is set in `vite.config.ts`).
 */
function footerOf(page: string): HTMLElement {
  const html = readFileSync(join(process.cwd(), page), 'utf8');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const footers = doc.querySelectorAll('footer');
  expect(footers).toHaveLength(1);
  const footer = footers[0];
  if (footer === undefined) throw new Error(`${page} has no footer`);
  // A child of <body>: outside #app, which main.ts overwrites when storage is blocked, and so a
  // contentinfo landmark.
  expect(footer.parentElement).toBe(doc.body);
  return footer;
}

/** Text with HTML source line breaks and indentation collapsed, as a browser renders it. */
function rendered(node: Node): string {
  return (node.textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe.each(PAGES)('the footer of %s', (page) => {
  it("carries YNAB's attribution word for word", () => {
    const paragraphs = [...footerOf(page).querySelectorAll('p')].map(rendered);
    for (const text of ATTRIBUTION) expect(paragraphs).toContain(text);
  });

  it('links the official YNAB website', () => {
    const link = [...footerOf(page).querySelectorAll('a')].find(
      (a) => rendered(a) === 'https://www.ynab.com',
    );
    expect(link?.getAttribute('href')).toBe('https://www.ynab.com');
  });

  it('links the privacy policy', () => {
    const link = [...footerOf(page).querySelectorAll('a')].find(
      (a) => rendered(a) === 'Privacy policy',
    );
    expect(link?.getAttribute('href')).toBe('/privacy.html');
  });
});

describe('the footers of both pages', () => {
  it('are the same, so neither copy drifts', () => {
    // Whitespace is ignored: Prettier may wrap the copies differently at different depths.
    const [app, policy] = PAGES.map((page) => footerOf(page).outerHTML.replace(/\s+/g, ' '));
    expect(policy).toBe(app);
  });
});
