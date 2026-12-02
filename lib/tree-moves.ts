/**
 * Plans for reorganising the document tree: moving documents and folders, renaming
 * folders, and keeping the list of empty folders in step, with every path cleaned the
 * way the backend stores it (`cleanPath`). Pure functions, free of React and Next.js
 * imports, so `node --test` runs them directly.
 *
 * A folder isn't stored anywhere: it is the `/`-separated path at the start of its
 * documents' names. Moving or renaming a folder means giving those documents new paths.
 */

/** One document's new path, as `POST /backend/documents/move` takes it. */
export interface DocMove {
  document_id: string;
  filename: string;
}

/**
 * The moves to send and the folder they concern (the folder a moved document lands in, or
 * a moved or renamed folder's new path), or why the change is refused (then nothing is sent).
 */
export type MovePlan = { moves: DocMove[]; folder: string } | { error: string };

/** The two fields of a document a plan needs. */
export interface DocRef {
  id: string;
  filename: string;
}

/**
 * localStorage key holding the empty folders kept in this browser: made with "New folder",
 * or left empty by a move.
 */
export const FOLDERS_KEY = 'mba-copilot:folders';

const MAX_FOLDER_NAME = 100;

/** The backend's longest document path (`MAX_DOCUMENT_PATH_LENGTH`). */
const MAX_PATH_LENGTH = 512;

// The edges of a segment to trim: what Python's str.strip() removes (the backend uses it),
// plus what JavaScript's trim() removes. Trimming both means the backend never changes a
// path cleaned here, so what the browser shows is what a reload brings back.
const SEGMENT_EDGES = /^[\s\x1c-\x1f\x85]+|[\s\x1c-\x1f\x85]+$/g;

/**
 * A document or folder path cleaned the way the backend stores it (`clean_document_path`):
 * every `/`-separated segment trimmed, and each backslash turned into "-". Null when a
 * segment is empty, "." or "..", or the path is too long: the backend refuses those.
 * Every path the tree creates or changes goes through here.
 */
export function cleanPath(path: string): string | null {
  const segments = path
    .split('/')
    .map((segment) => segment.replace(SEGMENT_EDGES, '').replace(/\\/g, '-'));
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return null;
  }
  const cleaned = segments.join('/');
  // Counted in characters, as Python's len() does, not UTF-16 units.
  return [...cleaned].length > MAX_PATH_LENGTH ? null : cleaned;
}

/** Why a path that `cleanPath` refuses can't be used, naming what was going there. */
const pathError = (name: string): string =>
  `"${name}" can't go there: full names, folders included, can be at most ` +
  `${MAX_PATH_LENGTH} characters, and folder names can't be blank.`;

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
 * Turn new paths into a plan: clean them the way the backend will, drop the ones that
 * don't change, and refuse the whole change if a path can't be cleaned or a moved
 * document would land on another document's path.
 */
function finish(docs: readonly DocRef[], renamed: Map<string, string>, folder: string): MovePlan {
  const moves: DocMove[] = [];
  for (const doc of docs) {
    const target = renamed.get(doc.id);
    if (target === undefined) continue;
    const cleaned = cleanPath(target);
    if (cleaned === null) return { error: pathError(baseName(target)) };
    if (cleaned !== doc.filename) moves.push({ document_id: doc.id, filename: cleaned });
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
  return { moves, folder };
}

/**
 * Move one document into `targetFolder` (`''` is the top level), keeping its name.
 * The plan's `folder` is where the document lands, cleaned like its path.
 */
export function planMoveDocument(
  docs: readonly DocRef[],
  documentId: string,
  targetFolder: string,
): MovePlan {
  const doc = docs.find((d) => d.id === documentId);
  // Dropped where it already is: nothing to do, even in a folder saved before cleaning.
  if (!doc || parentOf(doc.filename) === targetFolder) return { moves: [], folder: targetFolder };
  const target = joinPath(targetFolder, baseName(doc.filename));
  return finish(docs, new Map([[doc.id, target]]), parentOf(cleanPath(target) ?? target));
}

/**
 * A new empty folder named `name` inside `parent` (`''` is the top level): its cleaned
 * path, or why it can't be made. `emptyFolders` are the student's other empty folders.
 */
export function planNewFolder(
  docs: readonly DocRef[],
  emptyFolders: readonly string[],
  parent: string,
  name: string,
): { folder: string } | { error: string } {
  const problem = folderNameError(name);
  if (problem) return { error: problem };
  const folder = cleanPath(joinPath(parent, name.trim()));
  if (folder === null) return { error: pathError(name.trim()) };
  if (existingFolders(docs, emptyFolders).has(folder)) {
    return { error: 'A folder with that name is already there.' };
  }
  return { folder };
}

/** True when a folder may be moved into `targetFolder`: not into itself or its own subfolders. */
export function canMoveFolderInto(folderPath: string, targetFolder: string): boolean {
  return targetFolder !== folderPath && !isInside(targetFolder, folderPath);
}

/**
 * Move a folder, with everything inside it, into `targetFolder` (`''` is the top level).
 * `emptyFolders` are the student's empty folders, which count when checking for a clash.
 * The plan's `folder` is the folder's new path.
 */
export function planMoveFolder(
  docs: readonly DocRef[],
  folderPath: string,
  targetFolder: string,
  emptyFolders: readonly string[] = [],
): MovePlan {
  if (!canMoveFolderInto(folderPath, targetFolder)) {
    return { error: "A folder can't be moved into itself." };
  }
  const newFolder = cleanPath(joinPath(targetFolder, baseName(folderPath)));
  if (newFolder === null) return { error: pathError(baseName(folderPath)) };
  return (
    folderTakenError(docs, emptyFolders, folderPath, newFolder) ??
    finish(docs, rebaseDocuments(docs, folderPath, newFolder), newFolder)
  );
}

/** Rename a folder in place; every path inside it follows. The plan's `folder` is its new path. */
export function planRenameFolder(
  docs: readonly DocRef[],
  folderPath: string,
  newName: string,
  emptyFolders: readonly string[] = [],
): MovePlan {
  const problem = folderNameError(newName);
  if (problem) return { error: problem };
  const newFolder = cleanPath(joinPath(parentOf(folderPath), newName.trim()));
  if (newFolder === null) return { error: pathError(newName.trim()) };
  return (
    folderTakenError(docs, emptyFolders, folderPath, newFolder) ??
    finish(docs, rebaseDocuments(docs, folderPath, newFolder), newFolder)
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

/** The documents with saved moves applied: each moved document gets its new path. */
export function applyMoves<T extends DocRef>(docs: readonly T[], saved: readonly DocMove[]): T[] {
  const newPaths = new Map(saved.map((move) => [move.document_id, move.filename]));
  return docs.map((doc) => {
    const filename = newPaths.get(doc.id);
    return filename === undefined ? doc : { ...doc, filename };
  });
}

/**
 * The empty-folder list after `saved` moves of `docs`. Every folder the moves left
 * without documents is kept, so a folder that came from an upload stays like one made
 * with "New folder". `folder` is a folder that moved or was renamed as a whole: its empty
 * subfolders go along, and it isn't left behind at its old path.
 */
export function foldersAfterMove(
  emptyFolders: readonly string[],
  docs: readonly DocRef[],
  saved: readonly DocMove[],
  folder?: { from: string; to: string },
): string[] {
  const kept = folder ? rebaseFolderPaths(emptyFolders, folder.from, folder.to) : [...emptyFolders];
  const stillUsed = existingFolders(applyMoves(docs, saved), []);
  for (const path of existingFolders(docs, [])) {
    const wentAlong = folder !== undefined && (path === folder.from || isInside(path, folder.from));
    if (!wentAlong && !stillUsed.has(path) && !kept.includes(path)) kept.push(path);
  }
  return kept;
}

/** What saving moves did, for the tree and the student. */
export interface MoveOutcome {
  /** The moves the backend applied. */
  saved: DocMove[];
  /** What to tell the student when not every move was saved, or null when all were. */
  error: string | null;
}

/** `text` as a full sentence: ending in a full stop unless it ends in punctuation already. */
const asSentence = (text: string): string => {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/** The strings in `value` when it is a list, else none. */
const stringsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const RELOAD = 'Reload the page to see where your documents are.';

/**
 * Read the reply to `POST /backend/documents/move`: `ok` is the HTTP status check and
 * `body` the parsed JSON (anything, when it couldn't be read). A 200 lists the documents
 * `moved`, `not_found` and `failed`; one the reply doesn't mention counts as not moved,
 * like a failed one. Any other status means nothing was saved.
 */
export function moveOutcome(moves: readonly DocMove[], ok: boolean, body: unknown): MoveOutcome {
  const reply: Record<string, unknown> = typeof body === 'object' && body !== null ? { ...body } : {};
  if (!ok) {
    const reason = [reply.detail, reply.error].find(
      (value): value is string => typeof value === 'string' && value.trim() !== '',
    );
    return { saved: [], error: `${asSentence(reason ?? 'Moving failed.')} ${RELOAD}` };
  }
  const moved = stringsIn(reply.moved);
  const notFound = stringsIn(reply.not_found);
  const saved = moves.filter((move) => moved.includes(move.document_id));
  const missing = moves.filter(
    (move) => !moved.includes(move.document_id) && notFound.includes(move.document_id),
  ).length;
  const unmoved = moves.length - saved.length - missing; // failed, or left out of the reply
  const problems = [
    missing > 0 ? `${missing} document${missing === 1 ? ' was' : 's were'} not found.` : '',
    unmoved > 0 ? `${unmoved} document${unmoved === 1 ? '' : 's'} couldn't be moved.` : '',
  ].filter(Boolean);
  return { saved, error: problems.length > 0 ? `${problems.join(' ')} ${RELOAD}` : null };
}
