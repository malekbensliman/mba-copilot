/** Keyboard helpers, free of React imports so `node --test` runs them directly. */

/**
 * True while an input method (Chinese, Japanese or Korean typing) is using the key: Enter
 * then picks a word, and Escape drops one, so neither may act on the form. Safari sends
 * that Enter after the composition ends, marked only by keyCode 229.
 */
export function isImeComposing(event: { isComposing: boolean; keyCode: number }): boolean {
  return event.isComposing || event.keyCode === 229;
}
