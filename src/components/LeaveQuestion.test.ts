import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LeaveQuestion from './LeaveQuestion.svelte';

const question = {
  title: 'Switch plan and lose your changes?',
  text: 'Your setup changes are not saved on this device. If you switch plan, you lose them.',
  confirm: 'Switch and lose changes',
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function button(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

/** Shows the question. It ignores its buttons for the first 200 ms: `wait` is that by default. */
async function ask(wait = 200) {
  const onconfirm = vi.fn();
  const onstay = vi.fn();
  render(LeaveQuestion, { question, onconfirm, onstay });
  vi.advanceTimersByTime(wait);
  await tick();
  return { onconfirm, onstay };
}

describe('LeaveQuestion', () => {
  it('says what the user loses', async () => {
    await ask();
    const group = screen.getByRole('group', { name: question.title });
    const description = document.getElementById(group.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toBe(question.text);
  });

  it('confirms and stays with its buttons', async () => {
    const { onconfirm, onstay } = await ask();
    await fireEvent.click(button(question.confirm));
    expect(onconfirm).toHaveBeenCalledOnce();
    expect(onstay).not.toHaveBeenCalled();
    await fireEvent.click(button('Stay'));
    expect(onstay).toHaveBeenCalledOnce();
    expect(onconfirm).toHaveBeenCalledOnce();
  });

  it.each(['Stay', question.confirm])('stays on Escape on "%s"', async (name) => {
    const { onconfirm, onstay } = await ask();
    await fireEvent.keyDown(button(name), { key: 'Escape' });
    expect(onstay).toHaveBeenCalledOnce();
    expect(onconfirm).not.toHaveBeenCalled();
  });

  it('ignores the second tap of a double tap', async () => {
    const { onconfirm, onstay } = await ask(199);
    await fireEvent.click(button(question.confirm));
    await fireEvent.click(button('Stay'));
    expect(onconfirm).not.toHaveBeenCalled();
    expect(onstay).not.toHaveBeenCalled();
    expect(button(question.confirm).getAttribute('aria-disabled')).toBe('true');

    vi.advanceTimersByTime(1);
    await tick();
    await fireEvent.click(button(question.confirm));
    expect(onconfirm).toHaveBeenCalledOnce();
  });

  it.each(['Stay', question.confirm])('ignores an Enter key that is held on "%s"', async (name) => {
    await ask();
    const allowed = (repeat: boolean) => fireEvent.keyDown(button(name), { key: 'Enter', repeat });
    expect(await allowed(true)).toBe(false);
    expect(await allowed(false)).toBe(true);
  });
});
