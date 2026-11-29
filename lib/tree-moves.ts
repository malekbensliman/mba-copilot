/**
 * Plans for reorganising the document tree: moving documents and folders, renaming
 * folders, and keeping the list of empty folders in step. Pure functions, free of
 * React and Next.js imports, so `node --test` runs them directly.
 *
 * A folder isn't stored anywhere: it is the `/`-separated path at the start of its
 * documents' names. Moving or renaming a folder means giving those documents new paths.
 */

/** One document's new path, as `POST /backend/documents/move` takes it. */
export interface DocMove {
  document_id: string;
  filename: string;
}

/** The moves to send, or why the change is refused (then nothing is sent). */
export type MovePlan = { moves: DocMove[] } | { error: string };

/** The two fields of a document a plan needs. */
export interface DocRef {
  id: string;
  filename: string;
}

/** localStorage key holding the empty folders the student created (browser only). */
export const FOLDERS_KEY = 'mba-copilot:folders';

const MAX_FOLDER_NAME = 100;

/** Why a folder name can't be used, or null when it can. */
export function folderNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the folder a name.';
  if (/[/\\]/.test(trimmed)) return 'Folder names can\'t contain "/" or "\\".';
  if (trimmed === '.' || trimmed === '..') return 'That name is reserved.';
  if (trimmed.length > MAX_FOLDER_NAME) {
    return `Folder names can be at most ${MAX_FOLDER_NAME} characters.`;
  }
  return null;
}

/** The last segment of a path: a document's or folder's own name. */
export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** The folder a path sits in (`''` is the top level). */
export const parentOf = (path: string): string =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
/** A path inside `folder` (`''` is the top level). */
export const joinPath = (folder: string, name: string): string =>
  folder ? `${folder}/${name}` : name;
/** True when `path` is somewhere inside `folder` ("Week 10/x" is not inside "Week 1"). */
const isInside = (path: string, folder: string): boolean => path.startsWith(`${folder}/`);
/** "in "Week 1"" or "at the top level", for messages. */
const where = (folder: string): string => (folder ? `in "${folder}"` : 'at the top level');

/** Every folder that exists: those documents sit in, the empty ones, and their parents. */
function existingFolders(docs: readonly DocRef[], emptyFolders: readonly string[]): Set<string> {
  const folders = new Set<string>();
  const addWithParents = (folder: string) => {
    for (let path = folder; path && !folders.has(path); path = parentOf(path)) folders.add(path);
  };
  docs.forEach((doc) => addWithParents(parentOf(doc.filename)));
  emptyFolders.forEach(addWithParents);
  return folders;
}

/**
 * Refuse giving a folder a path another folder already has: that would silently merge
 * the two, which nothing can undo short of moving each document back by hand.
 */
function folderTakenError(
  docs: readonly DocRef[],
  emptyFolders: readonly string[],
  folderPath: string,
  newFolder: string,
): MovePlan | null {
  if (newFolder === folderPath || !existingFolders(docs, emptyFolders).has(newFolder)) return null;
  return { error: `A folder named "${baseName(newFolder)}" is already ${where(parentOf(newFolder))}.` };
}

/** New paths for every document inside `from`, as if that folder were renamed `to`. */
function rebaseDocuments(docs: readonly DocRef[], from: string, to: string): Map<string, string> {
  const renamed = new Map<string, string>();
  for (const doc of docs) {
    if (isInside(doc.filename, from)) renamed.set(doc.id, to + doc.filename.slice(from.length));
  }
  return renamed;
}

/**
 * Turn new paths into a plan: drop the ones that don't change, and refuse the whole
 * change if a moved document would land on another document's path.
 */
function finish(docs: readonly DocRef[], renamed: Map<string, string>): MovePlan {
  const moves: DocMove[] = [];
  for (const doc of docs) {
    const target = renamed.get(doc.id);
    if (target !== undefined && target !== doc.filename) {
      moves.push({ document_id: doc.id, filename: target });
    }
  }
  const movedIds = new Set(moves.map((move) => move.document_id));
  const taken = new Set(docs.filter((doc) => !movedIds.has(doc.id)).map((doc) => doc.filename));
  for (const move of moves) {
    if (taken.has(move.filename)) {
      const name = baseName(move.filename);
      return { error: `A document named "${name}" is already ${where(parentOf(move.filename))}.` };
    }
    taken.add(move.filename);
  }
  return { moves };
}

/** Move one document into `targetFolder` (`''` is the top level), keeping its name. */
export function planMoveDocument(
  docs: readonly DocRef[],
  documentId: string,
  targetFolder: string,
): MovePlan {
  const doc = docs.find((d) => d.id === documentId);
  if (!doc) return { moves: [] };
  return finish(docs, new Map([[doc.id, joinPath(targetFolder, baseName(doc.filename))]]));
}

/**
 * Move a folder, with everything inside it, into `targetFolder` (`''` is the top level).
 * `emptyFolders` are the student's empty folders, which count when checking for a clash.
 */
export function planMoveFolder(
  docs: readonly DocRef[],
  folderPath: string,
  targetFolder: string,
  emptyFolders: readonly string[] = [],
): MovePlan {
  if (targetFolder === folderPath || isInside(targetFolder, folderPath)) {
    return { error: "A folder can't be moved into itself." };
  }
  const newFolder = joinPath(targetFolder, baseName(folderPath));
  return (
    folderTakenError(docs, emptyFolders, folderPath, newFolder) ??
    finish(docs, rebaseDocuments(docs, folderPath, newFolder))
  );
}

/** Rename a folder in place; every path inside it follows. */
export function planRenameFolder(
  docs: readonly DocRef[],
  folderPath: string,
  newName: string,
  emptyFolders: readonly string[] = [],
): MovePlan {
  const problem = folderNameError(newName);
  if (problem) return { error: problem };
  const newFolder = joinPath(parentOf(folderPath), newName.trim());
  return (
    folderTakenError(docs, emptyFolders, folderPath, newFolder) ??
    finish(docs, rebaseDocuments(docs, folderPath, newFolder))
  );
}

/** The empty-folder list after the folder `from` is renamed or moved to `to`. */
export function rebaseFolderPaths(paths: readonly string[], from: string, to: string): string[] {
  return paths.map((path) =>
    path === from ? to : isInside(path, from) ? to + path.slice(from.length) : path,
  );
}

/** The empty-folder list without `folderPath` and the folders inside it. */
export function removeFolderPaths(paths: readonly string[], folderPath: string): string[] {
  return paths.filter((path) => path !== folderPath && !isInside(path, folderPath));
}
