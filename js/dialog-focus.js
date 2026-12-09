/** Keep keyboard focus in an open overlay and return it to its trigger. */
export function focusWithinDialog(container, event) {
  if (event.key !== 'Tab') return;
  const controls = [...container.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
    .filter((element) => element.getClientRects().length > 0);
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (!first) return;
  if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
}

export function restoreDialogFocus(element) {
  if (!element?.isConnected) return;
  const target = element.getClientRects().length > 0
    ? element
    : element.closest('details')?.querySelector('summary');
  target?.focus({ preventScroll: true });
}
