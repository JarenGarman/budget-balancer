/**
 * The colour tokens in `src/app.css` (ADR 0013) meet WCAG 2.2 AA in both colour schemes: 4.5:1
 * for text, 3:1 for UI parts and bars (SC 1.4.3, 1.4.11). axe in the e2e tests checks rendered
 * text too, but only on the screens it visits and never in a hover state; this checks the token
 * pairs the app uses, listed below, whatever the screen.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Group, Tier } from './lib/domain/types';

type Scheme = 'light' | 'dark';

/** One sRGB channel (0–255), linearised for the WCAG relative-luminance formula. */
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) throw new RangeError(`Not a #rrggbb colour: ${hex}`);
  const [r, g, b] = match.slice(1).map((part) => channel(parseInt(part, 16)));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** The WCAG contrast ratio of two `#rrggbb` colours, from 1 to 21. */
function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** The colour `color-mix(in srgb, a share%, b)` gives for two `#rrggbb` colours. */
function mix(a: string, b: string, share: number): string {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const over = channels(b);
  return `#${channels(a)
    .map((value, i) => Math.round((value * share + (over[i] ?? 0) * (100 - share)) / 100))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

function declarations(block: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (name !== undefined && value !== undefined) tokens[name] = value.trim();
  }
  return tokens;
}

/**
 * The custom properties in effect for a scheme: the top-level `:root` block (light, the
 * default), with the `prefers-color-scheme: dark` block's `:root` merged over it for dark.
 */
function readTokens(source: string, scheme: Scheme): Record<string, string> {
  // Without comments, so a commented-out token never counts.
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const light = /^:root\s*\{([^}]*)\}/m.exec(css)?.[1];
  if (light === undefined) throw new Error('app.css has no top-level :root block');
  if (scheme === 'light') return declarations(light);
  const dark = /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css)?.[1];
  if (dark === undefined) throw new Error('app.css has no dark :root block');
  return { ...declarations(light), ...declarations(dark) };
}

describe('contrastRatio', () => {
  it('gives 21 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('is the same either way round', () => {
    expect(contrastRatio('#1e1e2e', '#cba6f7')).toBeCloseTo(contrastRatio('#cba6f7', '#1e1e2e'));
  });

  it('refuses anything but #rrggbb', () => {
    expect(() => contrastRatio('red', '#ffffff')).toThrow(RangeError);
  });
});

describe('mix', () => {
  it('takes the given share of the first colour', () => {
    expect(mix('#ff0000', '#0000ff', 20)).toBe('#3300cc');
  });

  it('gives either colour at its end', () => {
    expect(mix('#89b4fa', '#1e1e2e', 100)).toBe('#89b4fa');
    expect(mix('#89b4fa', '#1e1e2e', 0)).toBe('#1e1e2e');
  });
});

describe('readTokens', () => {
  const css =
    ':root {\n  --a: #111111;\n  --b: #222222;\n}\n@media (prefers-color-scheme: dark) {\n  :root {\n    --a: #eeeeee;\n  }\n}\n';

  it('reads the light block for light', () => {
    expect(readTokens(css, 'light')).toEqual({ '--a': '#111111', '--b': '#222222' });
  });

  it('merges the dark block over the light one for dark', () => {
    expect(readTokens(css, 'dark')).toEqual({ '--a': '#eeeeee', '--b': '#222222' });
  });

  it('ignores commented-out tokens', () => {
    expect(readTokens(':root {\n  /* --a: #000000; */\n  --a: #111111;\n}\n', 'light')).toEqual({
      '--a': '#111111',
    });
  });
});

const APP_CSS = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');

const TEXT = ['--text', '--muted', '--accent', '--danger'];
const BACKGROUNDS = ['--surface', '--canvas'];
/**
 * Hovered buttons and badges sit on `--surface-raised`. Only body and muted text may go there:
 * Latte's accent and danger are about 4.45:1 on it, so they must not be text on a raised surface
 * (the delete button keeps its panel background on hover for this reason).
 */
const TEXT_ON_RAISED = ['--text', '--muted'];
const UI_PARTS = ['--border', '--focus', '--need', '--want', '--savings'];

/** The share of the group's colour in the label of a tier's lane, in percent, from app.css. */
function laneShare(tier: Exclude<Tier, 'S'>): number {
  const share = new RegExp(
    `\\[data-lane='${tier}'\\]\\s*\\{\\s*--tier:\\s*` +
      'color-mix\\(in srgb, var\\(--group\\) (\\d+)%, var\\(--surface\\)\\);',
  ).exec(APP_CSS)?.[1];
  if (share === undefined) throw new Error(`app.css has no mix for the lane of tier ${tier}`);
  return Number(share);
}

describe.each(['light', 'dark'] as const)('app.css tokens (%s)', (scheme) => {
  const tokens = readTokens(APP_CSS, scheme);
  const token = (name: string): string => {
    const value = tokens[name];
    if (value === undefined) throw new Error(`app.css has no ${name} for ${scheme}`);
    return value;
  };

  it('uses Catppuccin Mauve as the accent', () => {
    expect(token('--accent')).toBe(scheme === 'light' ? '#8839ef' : '#cba6f7');
  });

  it.each(TEXT.flatMap((fg) => BACKGROUNDS.map((bg) => [fg, bg])))(
    'text %s on %s is at least 4.5:1',
    (fg, bg) => {
      expect(contrastRatio(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(TEXT_ON_RAISED)('text %s on --surface-raised is at least 4.5:1', (fg) => {
    expect(contrastRatio(token(fg), token('--surface-raised'))).toBeGreaterThanOrEqual(4.5);
  });

  it('text on the accent is at least 4.5:1', () => {
    expect(contrastRatio(token('--on-accent'), token('--accent'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PARTS.flatMap((part) => BACKGROUNDS.map((bg) => [part, bg])))(
    'UI part %s on %s is at least 3:1',
    (part, bg) => {
      expect(contrastRatio(token(part), token(bg))).toBeGreaterThanOrEqual(3);
    },
  );

  it('group colours, used for group headings, are at least 4.5:1 on panels', () => {
    for (const group of ['--need', '--want', '--savings']) {
      expect(contrastRatio(token(group), token('--surface'))).toBeGreaterThanOrEqual(4.5);
    }
  });

  describe.each(['--need', '--want', '--savings'])('the lanes of a board in %s', (group) => {
    it.each(['A', 'B', 'C', 'D'] as const)(
      'text on the label of tier %s is at least 4.5:1',
      (tier) => {
        const label = mix(token(group), token('--surface'), laneShare(tier));
        expect(contrastRatio(token('--text'), label)).toBeGreaterThanOrEqual(4.5);
      },
    );

    it('text on the label of tier S, the full colour, is at least 4.5:1', () => {
      expect(contrastRatio(token('--on-accent'), token(group))).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('group colours are at least 3:1 on the raised surface (meter track)', () => {
    for (const group of ['--need', '--want', '--savings']) {
      expect(contrastRatio(token(group), token('--surface-raised'))).toBeGreaterThanOrEqual(3);
    }
  });
});

/** Each group's token. A `Record` over `Group`, so adding a group fails type checking here. */
const GROUP_TOKENS: Record<Group, string> = {
  need: '--need',
  want: '--want',
  savings: '--savings',
};

describe('tier lane rules', () => {
  it('get weaker from S to D, so the colour supports the order', () => {
    const shares = (['A', 'B', 'C', 'D'] as const).map(laneShare);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    expect(new Set(shares).size).toBe(4);
  });

  it('S is the full group colour with the text colour for a filled part', () => {
    expect(APP_CSS).toMatch(
      /\[data-lane='S'\]\s*\{\s*--tier:\s*var\(--group\);\s*--on-tier:\s*var\(--on-accent\);\s*\}/,
    );
  });
});

describe('group colour rules', () => {
  it.each(Object.entries(GROUP_TOKENS))('app.css gives %s its colour, %s', (group, token) => {
    const rule = new RegExp(
      `\\[data-group='${group}'\\]\\s*\\{\\s*--group:\\s*var\\(${token}\\);\\s*\\}`,
    );
    expect(APP_CSS).toMatch(rule);
  });
});
