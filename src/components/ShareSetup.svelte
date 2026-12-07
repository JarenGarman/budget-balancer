<!--
  Moves the setup to another device (spec §5.9, ADR 0004): "Send setup" opens the share sheet with
  a share link, or copies the link where the browser cannot share; "Export file" downloads the
  setup as JSON; "Import file" reads one back and hands its text to `onimport`, which asks before
  replacing anything.
-->
<script lang="ts">
  import type { Setup } from '../lib/domain/types';
  import { encodeShareFragment, setupToFile } from '../lib/setup/share';

  interface Props {
    setup: Setup;
    /** Whether a file can be imported now (the plan's categories have loaded). */
    canImport: boolean;
    /** Called with a chosen file's text. */
    onimport: (text: string) => void;
  }

  let { setup, canImport, onimport }: Props = $props();

  const FILE_NAME = 'budget-balancer-setup.json';

  /** What the last action did, read out. */
  let status = $state('');
  /** The link, shown to copy by hand when copying it failed. */
  let manualLink = $state<string | null>(null);

  async function link(): Promise<string> {
    return `${location.origin}${location.pathname}#${await encodeShareFragment(setup)}`;
  }

  async function copy(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      status = 'Link copied. Paste it into a message to the other phone.';
    } catch {
      // The clipboard can be refused (permissions, an insecure page); offer the link itself.
      manualLink = url;
      status = 'Could not copy the link. Copy it from the field below.';
    }
  }

  async function send(): Promise<void> {
    status = '';
    manualLink = null;
    const url = await link();
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Budget Balancer setup', url });
        return;
      } catch (error) {
        // The user closed the share sheet: nothing to say. Any other refusal falls back to copying.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    await copy(url);
  }

  function exportFile(): void {
    const url = URL.createObjectURL(setupToFile(setup));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = FILE_NAME;
    anchor.click();
    URL.revokeObjectURL(url);
    status = 'Setup file exported.';
  }

  async function importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Cleared so that choosing the same file again still fires `change`.
    input.value = '';
    if (file === undefined) return;
    status = '';
    let text: string;
    try {
      text = await file.text();
    } catch {
      status = 'Could not read that file.';
      return;
    }
    onimport(text);
  }
</script>

<div class="share">
  <p class="help">
    The link and the file hold your income and setup. Send them only to people you trust; anyone
    with them can read it.
  </p>
  <div class="buttons">
    <button type="button" class="primary" onclick={() => void send()}>Send setup</button>
    <button type="button" onclick={exportFile}>Export file</button>
    <label class="file" class:disabled={!canImport}>
      Import file
      <input
        type="file"
        accept="application/json,.json"
        disabled={!canImport}
        onchange={(event) => void importFile(event.currentTarget)}
      />
    </label>
  </div>
  {#if manualLink !== null}
    <label class="manual">
      Setup link
      <input
        type="text"
        readonly
        value={manualLink}
        onfocus={(event) => {
          event.currentTarget.select();
        }}
      />
    </label>
  {/if}
  <!-- Always present, so screen readers announce its first message. -->
  <p role="status" class="status">{status}</p>
</div>

<style>
  .share {
    display: grid;
    gap: var(--space-2);
  }

  p {
    margin: 0;
  }

  .help {
    color: var(--muted);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  /* The file input is styled as a button through its label; the input stays focusable. */
  .file {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-block-size: 2.75rem;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    cursor: pointer;
  }

  .file input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }

  /* The input covers the label, so its focus ring would be invisible; show it on the label. */
  .file:has(input:focus-visible) {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }

  .file.disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .manual {
    display: grid;
    gap: var(--space-1);
  }

  .manual input {
    inline-size: 100%;
  }
</style>
