<!--
  Moves the setup to another device (spec §5.9, ADR 0004). "Send setup" opens the share sheet with
  a share link; where the browser cannot share (or refuses), it copies the link, and where copying
  fails too, it shows the link to copy by hand. "Export file" downloads the setup as JSON; "Import
  file" reads one back and hands its text to `onimport`, which asks before replacing anything.

  The link is built whenever the setup changes, ahead of the click: Safari only opens the share
  sheet (or writes the clipboard) from within a tap, and building the link is asynchronous.
-->
<script lang="ts">
  import type { Setup } from '../lib/domain/types';
  import { errorName, log } from '../lib/log';
  import { encodeShareFragment, setupToFile } from '../lib/setup/share';

  interface Props {
    setup: Setup;
    /** Whether a file can be imported now (the plan has loaded and no import is waiting). */
    canImport: boolean;
    /** Called with a chosen file's text. */
    onimport: (text: string) => void;
  }

  let { setup, canImport, onimport }: Props = $props();

  const FILE_NAME = 'budget-balancer-setup.json';
  /** The same cap a share link may inflate to; a real setup file is a few kilobytes. */
  const MAX_FILE_BYTES = 1024 * 1024;
  /**
   * How long the exported file's URL stays valid. WebKit starts a blob download after the click
   * returns, so revoking at once can fail it; 40 s is FileSaver.js's long-standing choice.
   */
  const REVOKE_AFTER_MS = 40_000;

  const NOT_READY = 'The link is still being made. Try again in a moment.';
  const NO_LINK = 'Could not make a link in this browser. Use Export file instead.';

  /** The share link for the current setup, while it is built, or why it could not be. */
  let built = $state.raw<{ setup: Setup; url: string | null; failed: boolean } | null>(null);
  let url = $derived(built?.setup === setup ? built.url : null);
  let failed = $derived(built?.setup === setup && built.failed);

  $effect(() => {
    const current = setup;
    let stale = false;
    encodeShareFragment(current).then(
      (fragment) => {
        if (!stale) {
          built = {
            setup: current,
            // The site root, which every path serves: a deep path would only carry along.
            url: `${location.origin}/#${fragment}`,
            failed: false,
          };
        }
      },
      (error: unknown) => {
        // A browser without CompressionStream, or (a bug) a setup the schema refuses: the user is
        // told and pointed to the file, which needs neither. Only the error's class name is
        // logged: a setup error's message names fields of the user's data.
        if (stale) return;
        log('warn', 'share.link_not_made', { errorName: errorName(error) });
        built = { setup: current, url: null, failed: true };
        status = NO_LINK;
      },
    );
    return () => {
      stale = true;
    };
  });

  /** What the last action did, read out. */
  let status = $state('');
  /** The link, shown to copy by hand when copying it failed. */
  let manualLink = $state<string | null>(null);

  function copy(link: string): void {
    navigator.clipboard.writeText(link).then(
      () => {
        status = 'Link copied. Paste it into a message to the other phone.';
      },
      (error: unknown) => {
        // The clipboard can be refused (permissions, no recent tap); offer the link itself.
        log('warn', 'share.copy_failed', { errorName: errorName(error) });
        manualLink = link;
        status = 'Could not copy the link. Copy it from the field below.';
      },
    );
  }

  /** Runs within the click, with no `await` before the share sheet or clipboard call. */
  function send(): void {
    manualLink = null;
    if (url === null) {
      status = failed ? NO_LINK : NOT_READY;
      return;
    }
    status = '';
    const link = url;
    if (typeof navigator.share !== 'function') {
      copy(link);
      return;
    }
    navigator.share({ title: 'Budget Balancer setup', url: link }).catch((error: unknown) => {
      // The user closed the share sheet: nothing to say. Any other refusal falls back to copying.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      log('warn', 'share.sheet_failed', { errorName: errorName(error) });
      copy(link);
    });
  }

  function exportFile(): void {
    const fileUrl = URL.createObjectURL(setupToFile(setup));
    const anchor = document.createElement('a');
    anchor.href = fileUrl;
    anchor.download = FILE_NAME;
    anchor.click();
    setTimeout(() => {
      URL.revokeObjectURL(fileUrl);
    }, REVOKE_AFTER_MS);
    status = 'Setup file exported.';
  }

  async function importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Cleared so that choosing the same file again still fires `change`.
    input.value = '';
    if (file === undefined) return;
    status = '';
    if (file.size > MAX_FILE_BYTES) {
      status = 'That file is too large to be a setup file.';
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      // A file that vanished or cannot be read; anything else is a bug.
      if (!(error instanceof DOMException)) throw error;
      log('warn', 'share.file_unreadable', { errorName: errorName(error) });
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
    <!-- aria-disabled, not disabled, so pressing it early explains why nothing happens. -->
    <button type="button" class="primary" aria-disabled={url === null} onclick={send}>
      Send setup
    </button>
    <button type="button" onclick={exportFile}>Export file</button>
    <label class={['file', { disabled: !canImport }]}>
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
    background: var(--surface);
    cursor: pointer;
    transition-property: background-color, border-color;
    transition-duration: var(--duration);
    transition-timing-function: var(--ease);
  }

  .file:hover:not(.disabled) {
    background: var(--surface-raised);
    border-color: var(--hover-border);
  }

  @media (prefers-reduced-motion: reduce) {
    .file {
      transition: none;
    }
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
