/**
 * Makes the clicked link open in a new tab, so that the page and its changes stay (ADR 0023). Call it
 * from a `click` listener on the document. It does nothing for a click outside a link.
 *
 * The browser reads the target after the listeners, and the target goes away after that. Thus the
 * next click opens the link in the same tab again. No link of the app has a target of its own.
 */
export function openInNewTab({ target }: Event): void {
  const link = target instanceof Element ? target.closest('a') : null;
  if (link === null) return;
  link.target = '_blank';
  setTimeout(() => {
    link.removeAttribute('target');
  });
}
