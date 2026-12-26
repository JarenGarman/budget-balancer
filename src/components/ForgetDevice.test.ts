import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import ForgetDevice from './ForgetDevice.svelte';

const OPEN = 'Delete my data on this device';

describe('ForgetDevice', () => {
  it('asks before deleting, with focus on Cancel', async () => {
    const forget = vi.fn();
    render(ForgetDevice, { forget });

    await fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await tick();

    const confirm = screen.getByRole('group', { name: 'Delete your data on this device?' });
    expect(confirm.textContent).toMatch(/cannot be undone/i);
    expect(confirm.textContent).toMatch(/nothing in YNAB changes/i);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect(forget).not.toHaveBeenCalled();
  });

  it('says that the deletion covers every plan, and not only the open one', async () => {
    render(ForgetDevice, { forget: vi.fn() });
    await fireEvent.click(screen.getByRole('button', { name: OPEN }));

    const confirm = screen.getByRole('group', { name: 'Delete your data on this device?' });
    expect(confirm.textContent).toMatch(/setup\s+and\s+preview\s+of\s+every\s+plan/i);
    expect(confirm.textContent).toMatch(/your\s+YNAB\s+sign-in/i);
  });

  it('deletes when confirmed and closes the question', async () => {
    const forget = vi.fn();
    render(ForgetDevice, { forget });
    await fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();
    expect(forget).toHaveBeenCalledOnce();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('cancels without deleting and returns focus to the first button', async () => {
    const forget = vi.fn();
    render(ForgetDevice, { forget });
    await fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await tick();

    expect(screen.queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: OPEN }));
    expect(forget).not.toHaveBeenCalled();
  });

  it('cancels with Escape', async () => {
    render(ForgetDevice, { forget: vi.fn() });
    await fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await tick();
    await fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' });
    await tick();
    expect(screen.queryByRole('group')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await tick();
    await fireEvent.keyDown(screen.getByRole('button', { name: 'Delete' }), { key: 'Escape' });
    await tick();
    expect(screen.queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: OPEN }));
  });
});
