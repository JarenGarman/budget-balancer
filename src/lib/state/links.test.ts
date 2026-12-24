import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openInNewTab } from './links';

/** For each click: the target of the link on the page, when the browser would follow the link. */
let followed: (string | undefined)[];

/** Runs after the listener of the test, as the browser does, and stops jsdom from leaving the page. */
function follow(event: Event): void {
  followed.push(document.querySelector('a')?.target);
  event.preventDefault();
}

beforeEach(() => {
  vi.useFakeTimers();
  followed = [];
  document.addEventListener('click', openInNewTab);
  window.addEventListener('click', follow);
});

afterEach(() => {
  document.removeEventListener('click', openInNewTab);
  window.removeEventListener('click', follow);
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('openInNewTab', () => {
  it.each([
    ['a link', 'a'],
    ['an element in a link', 'strong'],
  ])('makes a click on %s open a new tab, for this click only', (_, clicked) => {
    document.body.innerHTML = '<a href="/privacy.html"><strong>Privacy policy</strong></a>';
    document.querySelector<HTMLElement>(clicked)?.click();
    expect(followed).toEqual(['_blank']);
    vi.runAllTimers();
    expect(document.querySelector('a')?.hasAttribute('target')).toBe(false);
  });

  it('does nothing for a click outside a link', () => {
    document.body.innerHTML = '<a href="/privacy.html">Privacy policy</a><button>Stay</button>';
    document.querySelector('button')?.click();
    expect(followed).toEqual(['']);
  });
});
