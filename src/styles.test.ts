/**
 * Components and page stylesheets take every colour from the tokens in `src/app.css` (ADR 0013),
 * so a scheme changes in one place and `src/theme.test.ts` can check the pairs the app uses.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Colour functions and hex values. Named colours are caught separately below. */
const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;

/** The 148 CSS named colours. System colours (`Canvas`, `Highlight`, …) are allowed. */
const CSS_NAMED_COLOURS = [
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
];

/** A named colour as a word in a declaration's value. */
const NAMED_COLOUR = new RegExp(`:\\s*[^;{}]*\\b(?:${CSS_NAMED_COLOURS.join('|')})\\b`, 'i');

/** Svelte components, and stylesheets other than `app.css` (which defines the tokens). */
function styledFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : styledFiles(path);
    const styled =
      entry.name.endsWith('.svelte') || (entry.name.endsWith('.css') && entry.name !== 'app.css');
    return styled ? [path] : [];
  });
}

/** The file's CSS (a component's `<style>` blocks, or a whole stylesheet), comments removed. */
function styleOf(file: string): string {
  const source = readFileSync(file, 'utf8');
  const css = file.endsWith('.css')
    ? source
    : [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
        .map((match) => match[1] ?? '')
        .join('\n');
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

const FILES = styledFiles(join(process.cwd(), 'src'));

describe('component styles', () => {
  it('recognises colour literals and named colours', () => {
    expect('color: #fff;').toMatch(COLOUR_LITERAL);
    expect('background: rgb(0 0 0);').toMatch(COLOUR_LITERAL);
    expect('border: 1px solid white;').toMatch(NAMED_COLOUR);
    expect('color: navy;').toMatch(NAMED_COLOUR);
    expect('background: Highlight;').not.toMatch(NAMED_COLOUR);
    expect('color: var(--text);').not.toMatch(COLOUR_LITERAL);
    expect('outline: 2px solid CanvasText;').not.toMatch(NAMED_COLOUR);
  });

  it('finds the components and the privacy page stylesheet', () => {
    expect(FILES.length).toBeGreaterThan(10);
    expect(FILES.some((file) => file.endsWith('privacy.css'))).toBe(true);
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
