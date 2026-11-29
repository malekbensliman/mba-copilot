/**
 * Which documents a question searches, given the ticks in the document tree.
 * Free of React and Next.js imports so `node --test` runs it directly.
 */

/** localStorage key holding the IDs of the documents the student unticked. */
export const DESELECTED_KEY = 'mba-copilot:deselected-documents';

/**
 * The chat request's `document_ids`: `undefined` searches every document and `[]` none.
 * `null` means the document list hasn't loaded, so the ticks can't be honoured and
 * nothing may be asked yet. Only documents that exist now count, so a stale ID (say,
 * from a same-name re-upload) can't make a partial selection look complete.
 */
export function retrievalScope(
  selectedIds: readonly string[],
  documentIds: readonly string[],
  loaded: boolean,
): string[] | undefined | null {
  if (!loaded) return null;
  const selected = documentIds.filter((id) => selectedIds.includes(id));
  return selected.length === documentIds.length ? undefined : selected;
}

/** The status line's description of what a question will search. */
export function scopeLabel(
  selectedIds: readonly string[],
  documentIds: readonly string[],
  loaded: boolean,
): string {
  const scope = retrievalScope(selectedIds, documentIds, loaded);
  if (scope === null) return 'your documents';
  if (scope === undefined) return 'all documents';
  if (scope.length === 0) return 'no documents';
  return `${scope.length} selected document${scope.length === 1 ? '' : 's'}`;
}

/** After the documents load: tick every one except those the student unticked before. */
export function restoreSelection(
  documentIds: readonly string[],
  deselectedIds: readonly string[],
): string[] {
  return documentIds.filter((id) => !deselectedIds.includes(id));
}

/** The current documents that aren't ticked: what to remember across reloads. */
export function deselectedOf(
  documentIds: readonly string[],
  selectedIds: readonly string[],
): string[] {
  return documentIds.filter((id) => !selectedIds.includes(id));
}
