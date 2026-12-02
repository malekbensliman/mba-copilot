/**
 * Where an uploaded file is stored and which documents it replaces. Pure functions, free
 * of React and Next.js imports, so `node --test` runs them directly.
 */
import { cleanPath, type DocRef } from './tree-moves.ts';

/**
 * The path an uploaded file is stored at: its folder path from a folder upload or a drop
 * (`rawPath`, which can start with "./" or "/"), cleaned like every path the tree makes.
 * A folder path that can't be used falls back to the bare file name; null when even that
 * can't be used.
 */
export function uploadPath(rawPath: string, fileName: string): string | null {
  const path = rawPath.replace(/^\.\//, '').replace(/^\//, '');
  return cleanPath(path || fileName) ?? cleanPath(fileName);
}

/**
 * The documents an upload to `path` replaces: the ones the browser shows at that path.
 * The backend deletes exactly these, instead of matching paths itself: right after a
 * move it can still list a document at its old path. A document saved before paths were
 * cleaned is compared by its cleaned path, so its re-upload still replaces it.
 */
export function replaceIdsFor(documents: readonly DocRef[], path: string): string[] {
  return documents
    .filter((doc) => (cleanPath(doc.filename) ?? doc.filename) === path)
    .map((doc) => doc.id);
}

/** The document list after an upload: the documents it replaced go, and the new one is added. */
export function withUploadedDocument<T extends DocRef>(
  documents: readonly T[],
  uploaded: T,
  replacedIds: readonly string[],
): T[] {
  return [
    ...documents.filter((doc) => doc.id !== uploaded.id && !replacedIds.includes(doc.id)),
    uploaded,
  ];
}

/** True for a list of document IDs (non-blank strings), the shape `replace_ids` must have. */
export function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string' && id.trim() !== '');
}
