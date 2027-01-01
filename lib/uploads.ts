/**
 * Where an uploaded file is stored, which documents it replaces, and discarding one that
 * failed partway. Pure functions, free of React and Next.js imports, so `node --test`
 * runs them directly.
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
 * move it can still list a document at its old path.
 *
 * Only when none is at exactly that path does an old path saved before cleaning count
 * (say "Week 1 /a.pdf" for "Week 1/a.pdf"), so a re-upload still replaces its old copy
 * but never a different look-alike document. Several different old paths that look
 * alike can't be told apart, so then none is replaced.
 */
export function replaceIdsFor(documents: readonly DocRef[], path: string): string[] {
  const exact = documents.filter((doc) => doc.filename === path);
  if (exact.length > 0) return exact.map((doc) => doc.id);
  const lookAlikes = documents.filter((doc) => cleanPath(doc.filename) === path);
  const oldPaths = new Set(lookAlikes.map((doc) => doc.filename));
  return oldPaths.size === 1 ? lookAlikes.map((doc) => doc.id) : [];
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

/**
 * Run `read` again, once, when its reply never arrived. Reading a file with many pictures
 * takes a while, and the connection sometimes breaks although the server did its part: the
 * browser reports that as a TypeError ("Failed to fetch"), or a cut-off reply as a
 * SyntaxError. Errors the server did send are not retried.
 */
export async function againIfReplyLost<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof TypeError || err instanceof SyntaxError) return read();
    throw err;
  }
}

/**
 * Index an extracted upload with `embed`, or `discard` it when indexing fails partway: its
 * first batches are already stored, but it never reaches the list, so a retry couldn't
 * replace it and a partial copy would show up after a reload. The discard is best effort,
 * and the indexing error, not the discard's, is what the student sees.
 */
export async function embedOrDiscard(
  embed: () => Promise<void>,
  discard: () => Promise<unknown>,
): Promise<void> {
  try {
    await embed();
  } catch (err) {
    try {
      await discard();
    } catch {
      // Best effort: the indexing error is the one to report.
    }
    throw err;
  }
}
