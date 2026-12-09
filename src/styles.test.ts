/**
 * Components take every colour from the tokens in `src/app.css` (ADR 0013), so a scheme changes
 * in one place and `src/theme.test.ts`'s contrast checks cover every colour on screen.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Colour functions and hex values. Named colours are caught separately below. */
const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;

/** Named colours a stylesheet might reach for; system colours (`Canvas`, …) are allowed. */
const NAMED_COLOUR =
  /:\s*[^;{}]*\b(?:white|black|red|green|blue|gr[ae]y|silver|orange|yellow|purple|pink)\b/i;

function svelteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : svelteFiles(path);
    return entry.name.endsWith('.svelte') ? [path] : [];
  });
}

/** The contents of the file's `<style>` blocks, comments removed. */
function styleOf(file: string): string {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    .map((match) => match[1] ?? '')
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

const FILES = svelteFiles(join(process.cwd(), 'src'));

describe('component styles', () => {
  it('recognises colour literals and named colours', () => {
    expect('color: #fff;').toMatch(COLOUR_LITERAL);
    expect('background: rgb(0 0 0);').toMatch(COLOUR_LITERAL);
    expect('border: 1px solid white;').toMatch(NAMED_COLOUR);
    expect('color: var(--text);').not.toMatch(COLOUR_LITERAL);
    expect('outline: 2px solid CanvasText;').not.toMatch(NAMED_COLOUR);
  });

  it('finds the components', () => {
    expect(FILES.length).toBeGreaterThan(10);
  });

  it.each(FILES.map((file) => [file.slice(process.cwd().length + 1), file]))(
    '%s uses colour tokens only',
    (_name, file) => {
      const css = styleOf(file);
      expect(css).not.toMatch(COLOUR_LITERAL);
      expect(css).not.toMatch(NAMED_COLOUR);
    },
  );
});
