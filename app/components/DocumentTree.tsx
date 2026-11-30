'use client';

import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import {
  baseName,
  folderNameError,
  joinPath,
  parentOf,
  planMoveDocument,
  planMoveFolder,
  planRenameFolder,
  rebaseFolderPaths,
  removeFolderPaths,
  type DocMove,
  type MovePlan,
} from '@/lib/tree-moves';
import type { Document } from '../types';

interface DocumentTreeProps {
  documents: Document[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  onDelete: (id: string) => void;
  /** Folders the student created that hold no documents yet (kept in this browser). */
  folders: string[];
  onFoldersChange: (paths: string[]) => void;
  /** Saves path changes; resolves to an error message, or null once they're saved. */
  onMove: (moves: DocMove[]) => Promise<string | null>;
}

interface TreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  document?: Document;
  children: TreeNode[];
  documentIds: string[]; // All document IDs in this folder and subfolders
}

/** What is being dragged: a document (by ID) or a folder (by path). */
type Dragged = { kind: 'document'; id: string } | { kind: 'folder'; path: string };

/** The open folder-name input: a new folder inside `parent`, or renaming `path`. */
type Editing = { mode: 'create'; parent: string } | { mode: 'rename'; path: string };

/** The top level of the tree, as a folder path. */
const TOP_LEVEL = '';

/** A private drag type, so dropping on the chat box doesn't paste an ID into it. */
const DRAG_TYPE = 'application/x-mba-copilot-item';

/** Build the folder tree from the documents' paths plus the student's empty folders. */
function buildTree(documents: Document[], folders: string[]): TreeNode {
  const root: TreeNode = {
    name: 'My Documents',
    path: TOP_LEVEL,
    type: 'folder',
    children: [],
    documentIds: [],
  };

  // Find the folder node for `path`, creating it and any missing parents.
  const folderNode = (path: string): TreeNode => {
    let node = root;
    if (!path) return node;
    const parts = path.split('/');
    for (let i = 0; i < parts.length; i++) {
      const folderPath = parts.slice(0, i + 1).join('/');
      let child = node.children.find((c) => c.type === 'folder' && c.path === folderPath);
      if (!child) {
        child = { name: parts[i], path: folderPath, type: 'folder', children: [], documentIds: [] };
        node.children.push(child);
      }
      node = child;
    }
    return node;
  };

  for (const doc of documents) {
    folderNode(parentOf(doc.filename)).children.push({
      name: baseName(doc.filename),
      path: doc.filename,
      type: 'file',
      document: doc,
      children: [],
      documentIds: [doc.id],
    });
  }
  for (const path of folders) folderNode(path);

  // Recursively collect document IDs for each folder
  const collectDocumentIds = (node: TreeNode): string[] => {
    if (node.type === 'file') return node.documentIds;
    node.documentIds = node.children.flatMap(collectDocumentIds);
    return node.documentIds;
  };
  collectDocumentIds(root);

  // Sort: folders first, then files, alphabetically
  const sortChildren = (node: TreeNode) => {
    node.children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    node.children.forEach(sortChildren);
  };
  sortChildren(root);

  return root;
}

/** An inline folder-name field: Enter saves, Escape or clicking away cancels. */
function NameInput({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSubmit(value);
        } else if (e.key === 'Escape') {
          onCancel();
        }
      }}
      onBlur={onCancel}
      onClick={(e) => e.stopPropagation()}
      placeholder="Folder name"
      aria-label="Folder name"
      maxLength={100}
      className="flex-1 min-w-0 px-2 py-1 text-sm border border-columbia-400 rounded focus:outline-none focus:ring-2 focus:ring-columbia-300"
    />
  );
}

export default function DocumentTree({
  documents,
  selectedIds,
  onSelectionChange,
  onDelete,
  folders,
  onFoldersChange,
  onMove,
}: DocumentTreeProps) {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  // The drag in progress: the ref drives the logic from the very first event, the state
  // only what's drawn (set a frame later, see startDrag).
  const draggedRef = useRef<Dragged | null>(null);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const tree = useMemo(() => buildTree(documents, folders), [documents, folders]);

  const folderPaths = useMemo(() => {
    const paths = new Set<string>();
    const walk = (node: TreeNode) => {
      for (const child of node.children) {
        if (child.type === 'folder') {
          paths.add(child.path);
          walk(child);
        }
      }
    };
    walk(tree);
    return paths;
  }, [tree]);

  const expand = (path: string) => {
    if (path) setExpandedFolders((prev) => new Set(prev).add(path));
  };

  const toggleDocument = (id: string) => {
    if (selectedIds.includes(id)) {
      onSelectionChange(selectedIds.filter((sid) => sid !== id));
    } else {
      onSelectionChange([...selectedIds, id]);
    }
  };

  const toggleFolder = (path: string) => {
    const newExpanded = new Set(expandedFolders);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpandedFolders(newExpanded);
  };

  const toggleFolderSelection = (node: TreeNode) => {
    const folderDocIds = node.documentIds;
    const allFolderSelected = folderDocIds.every((id) => selectedIds.includes(id));

    if (allFolderSelected) {
      // Deselect all docs in this folder
      onSelectionChange(selectedIds.filter((id) => !folderDocIds.includes(id)));
    } else {
      // Select all docs in this folder
      const newSelection = new Set([...selectedIds, ...folderDocIds]);
      onSelectionChange(Array.from(newSelection));
    }
  };

  /** Run a plan: show why it's refused, or save its moves, then call `after`. */
  const run = async (plan: MovePlan, after?: () => void) => {
    if ('error' in plan) {
      setError(plan.error);
      return;
    }
    setError(null);
    if (plan.moves.length > 0) {
      setBusy(true);
      const problem = await onMove(plan.moves);
      setBusy(false);
      if (problem) {
        setError(problem);
        return;
      }
    }
    after?.();
  };

  /** Keep the empty folders and the open folders in step with a renamed or moved folder. */
  const followFolder = (from: string, to: string) => {
    onFoldersChange(rebaseFolderPaths(folders, from, to));
    setExpandedFolders((prev) => new Set(rebaseFolderPaths([...prev], from, to)));
  };

  const startCreate = (parent: string) => {
    setEditing({ mode: 'create', parent });
    setError(null);
    expand(parent);
  };

  const submitName = (value: string) => {
    if (!editing) return;
    const problem = folderNameError(value);
    if (problem) {
      setError(problem);
      return;
    }
    const name = value.trim();
    if (editing.mode === 'create') {
      const path = joinPath(editing.parent, name);
      if (folderPaths.has(path)) {
        setError('A folder with that name is already there.');
        return;
      }
      onFoldersChange([...folders, path]);
      setEditing(null);
      setError(null);
      return;
    }
    const from = editing.path;
    const to = joinPath(parentOf(from), name);
    const plan = planRenameFolder(documents, from, name, folders);
    if ('error' in plan) {
      setError(plan.error); // keep the input open, so the name can be fixed
      return;
    }
    setEditing(null);
    if (to !== from) void run(plan, () => followFolder(from, to));
  };

  const deleteFolder = async (node: TreeNode) => {
    const docCount = node.documentIds.length;
    if (
      docCount > 0 &&
      !confirm(
        `Delete folder "${node.name}" and all ${docCount} document${docCount !== 1 ? 's' : ''} inside?`,
      )
    ) {
      return;
    }
    // Delete all documents in this folder in parallel
    await Promise.all(node.documentIds.map((id) => onDelete(id)));
    onFoldersChange(removeFolderPaths(folders, node.path));
  };

  const startDrag = (event: DragEvent<HTMLDivElement>, item: Dragged) => {
    if (busy || editing) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    // Firefox only starts a drag once some data is set.
    event.dataTransfer.setData(DRAG_TYPE, item.kind === 'document' ? item.id : item.path);
    draggedRef.current = item;
    // Nothing on screen may change during dragstart: Chrome and Safari cancel the drag
    // when the row has moved out from under the cursor by the time the drag begins.
    // Draw the drag state on the next frame instead, unless the drag already ended.
    requestAnimationFrame(() => {
      if (draggedRef.current === item) setDragged(item);
    });
  };

  const endDrag = () => {
    draggedRef.current = null;
    setDragged(null);
    setDropTarget(null);
  };

  // Accepting dragenter as well as dragover is what lets Safari drop here.
  const dragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (draggedRef.current) event.preventDefault();
  };

  const dragOver = (event: DragEvent<HTMLDivElement>, folderPath: string) => {
    if (!draggedRef.current) return;
    event.preventDefault(); // allow the drop
    event.dataTransfer.dropEffect = 'move';
    if (dropTarget !== folderPath) setDropTarget(folderPath);
  };

  const drop = (event: DragEvent<HTMLDivElement>, folderPath: string) => {
    event.preventDefault();
    const item = draggedRef.current;
    endDrag();
    if (!item) return;
    if (item.kind === 'document') {
      void run(planMoveDocument(documents, item.id, folderPath), () => expand(folderPath));
      return;
    }
    const to = joinPath(folderPath, baseName(item.path));
    if (to === item.path) return; // dropped where it already is
    void run(planMoveFolder(documents, item.path, folderPath, folders), () => {
      followFolder(item.path, to);
      expand(folderPath);
    });
  };

  const createRow = (parent: string, depth: number) => (
    <div
      key={`new:${parent}`}
      className="flex items-center gap-2 px-3 py-2 bg-columbia-50"
      style={{ paddingLeft: `${depth * 1.5 + 0.75}rem` }}
    >
      <FolderPlus className="w-4 h-4 text-amber-500 flex-shrink-0" />
      <NameInput initial="" onSubmit={submitName} onCancel={() => setEditing(null)} />
    </div>
  );

  const renderNode = (node: TreeNode, depth: number = 0) => {
    if (node.type === 'file' && node.document) {
      const doc = node.document;
      const isSelected = selectedIds.includes(doc.id);
      const isDragged = dragged?.kind === 'document' && dragged.id === doc.id;
      const paddingLeft = `${depth * 1.5 + 2.25}rem`; // 1.5rem per level, past the folder chevron

      return (
        <div
          key={`file:${node.path}`}
          draggable={!busy}
          onDragStart={(e) => startDrag(e, { kind: 'document', id: doc.id })}
          onDragEnd={endDrag}
          className={`flex items-center gap-2.5 px-3 py-2.5 hover:bg-columbia-50 group transition-colors ${
            isSelected ? 'bg-blue-50/50' : 'bg-white'
          } ${isDragged ? 'opacity-50' : ''}`}
          style={{ paddingLeft }}
        >
          <div
            className={`w-5 h-5 rounded border-2 flex items-center justify-center cursor-pointer transition-all ${
              isSelected
                ? 'bg-columbia-600 border-columbia-600 shadow-sm'
                : 'border-slate-400 hover:border-columbia-500 hover:shadow-sm'
            }`}
            onClick={() => toggleDocument(doc.id)}
          >
            {isSelected && <Check className="w-3.5 h-3.5 text-white font-bold" />}
          </div>
          <FileText className={`w-4 h-4 flex-shrink-0 ${isSelected ? 'text-columbia-600' : 'text-slate-500'}`} />
          <div className="flex-1 min-w-0" title={`${doc.filename}\n${doc.chunks} chunk${doc.chunks !== 1 ? 's' : ''}`}>
            <p
              className={`text-sm truncate cursor-pointer hover:text-columbia-600 transition-colors font-medium ${
                isSelected ? 'text-slate-800' : 'text-slate-700'
              }`}
              onClick={() => toggleDocument(doc.id)}
            >
              {node.name}
            </p>
            <p className="text-xs text-slate-500 font-medium truncate">
              {doc.chunks} chunk{doc.chunks !== 1 ? 's' : ''} • {doc.filename}
            </p>
          </div>
          <button
            onClick={() => onDelete(doc.id)}
            className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-red-50 rounded transition-all"
            title="Delete document"
          >
            <Trash2 className="w-4 h-4 text-red-500 hover:text-red-600" />
          </button>
        </div>
      );
    }

    if (node.type === 'folder') {
      const isExpanded = expandedFolders.has(node.path);
      const folderDocIds = node.documentIds;
      const allFolderSelected = folderDocIds.length > 0 && folderDocIds.every((id) => selectedIds.includes(id));
      const someFolderSelected = folderDocIds.some((id) => selectedIds.includes(id)) && !allFolderSelected;
      const isRenaming = editing?.mode === 'rename' && editing.path === node.path;
      const isDropTarget = dropTarget === node.path;
      const paddingLeft = `${depth * 1.5 + 0.75}rem`;

      return (
        <div key={`folder:${node.path}`}>
          <div
            draggable={!busy && !isRenaming}
            onDragStart={(e) => startDrag(e, { kind: 'folder', path: node.path })}
            onDragEnd={endDrag}
            onDragEnter={dragEnter}
            onDragOver={(e) => dragOver(e, node.path)}
            onDrop={(e) => drop(e, node.path)}
            className={`flex items-center gap-2 px-3 py-2.5 cursor-pointer group transition-colors ${
              isDropTarget ? 'bg-columbia-100 ring-2 ring-inset ring-columbia-400' : 'bg-white hover:bg-columbia-50'
            }`}
            style={{ paddingLeft }}
          >
            <div
              className="flex items-center gap-2 flex-1 min-w-0"
              onClick={() => {
                if (!isRenaming) toggleFolder(node.path);
              }}
            >
              {isExpanded ? (
                <ChevronDown className="w-4 h-4 text-slate-600 flex-shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-600 flex-shrink-0" />
              )}
              {isExpanded ? (
                <FolderOpen className="w-4 h-4 text-amber-500 flex-shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-amber-500 flex-shrink-0" />
              )}
              {isRenaming ? (
                <NameInput initial={node.name} onSubmit={submitName} onCancel={() => setEditing(null)} />
              ) : (
                <span
                  className="text-sm font-medium text-slate-700 flex-1 truncate"
                  title={
                    folderDocIds.length === 0
                      ? 'Empty folder: kept in this browser until you move a document into it'
                      : node.path
                  }
                >
                  {node.name}
                </span>
              )}
              <span className="text-xs font-medium text-slate-500">{folderDocIds.length}</span>
            </div>
            {!isRenaming && (
              <>
                <button
                  onClick={() => startCreate(node.path)}
                  disabled={busy}
                  className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-columbia-100 rounded transition-all"
                  title="New folder inside"
                >
                  <FolderPlus className="w-4 h-4 text-columbia-600" />
                </button>
                <button
                  onClick={() => {
                    setEditing({ mode: 'rename', path: node.path });
                    setError(null);
                  }}
                  disabled={busy}
                  className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-columbia-100 rounded transition-all"
                  title="Rename folder"
                >
                  <Pencil className="w-4 h-4 text-columbia-600" />
                </button>
                {folderDocIds.length > 0 && (
                  <div
                    className={`w-5 h-5 rounded border-2 flex items-center justify-center cursor-pointer transition-all opacity-0 group-hover:opacity-100 ${
                      allFolderSelected
                        ? 'bg-columbia-600 border-columbia-600 shadow-sm opacity-100'
                        : someFolderSelected
                        ? 'bg-columbia-300 border-columbia-500 shadow-sm opacity-100'
                        : 'border-slate-400 hover:border-columbia-500 hover:shadow-sm'
                    }`}
                    onClick={() => toggleFolderSelection(node)}
                    title={allFolderSelected ? 'Deselect folder' : 'Select folder'}
                  >
                    {(allFolderSelected || someFolderSelected) && (
                      <Check className="w-3.5 h-3.5 text-white font-bold" />
                    )}
                  </div>
                )}
                <button
                  onClick={() => deleteFolder(node)}
                  disabled={busy}
                  className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-red-50 rounded transition-all"
                  title="Delete folder"
                >
                  <Trash2 className="w-4 h-4 text-red-500 hover:text-red-600" />
                </button>
              </>
            )}
          </div>
          {isExpanded && (
            <div className="divide-y divide-slate-100">
              {editing?.mode === 'create' && editing.parent === node.path && createRow(node.path, depth + 1)}
              {node.children.map((child) => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  const isEmpty = documents.length === 0 && folders.length === 0;

  // The artificial "My Documents" root isn't shown: its children are the top level.
  return (
    <div className="border-2 border-slate-300 rounded-lg overflow-hidden shadow-sm">
      {/* The header doubles as the "top level" drop target while dragging. It keeps one
          height either way, so nothing shifts under the cursor. */}
      <div
        onDragEnter={dragEnter}
        onDragOver={(e) => dragOver(e, TOP_LEVEL)}
        onDrop={(e) => drop(e, TOP_LEVEL)}
        className={`flex items-center justify-between gap-2 h-9 px-3 border-b ${
          dragged
            ? dropTarget === TOP_LEVEL
              ? 'bg-columbia-100 border-columbia-400 text-columbia-800'
              : 'bg-columbia-50 border-dashed border-columbia-300 text-columbia-700'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        {dragged ? (
          <span className="flex-1 text-xs text-center">Drop here to move to the top level</span>
        ) : (
          <>
            <span className="text-xs text-slate-500">
              {isEmpty ? 'Your documents' : 'Drag to move documents and folders'}
            </span>
            <button
              onClick={() => startCreate(TOP_LEVEL)}
              disabled={busy}
              className="flex items-center gap-1 text-xs font-medium text-columbia-700 hover:text-columbia-800 disabled:opacity-50"
              title="New folder"
            >
              <FolderPlus className="w-4 h-4" />
              New folder
            </button>
          </>
        )}
      </div>
      {error && (
        <div role="alert" className="flex items-start gap-2 px-3 py-2 text-xs text-red-700 bg-red-50 border-b border-red-200">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss" title="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="divide-y divide-slate-100">
        {editing?.mode === 'create' && editing.parent === TOP_LEVEL && createRow(TOP_LEVEL, 0)}
        {tree.children.map((child) => renderNode(child, 0))}
      </div>
      {isEmpty && !editing && (
        <p className="text-sm text-slate-400 text-center py-4">
          No documents yet. Upload some to get started!
        </p>
      )}
      {busy && <p className="px-3 py-1.5 text-xs text-slate-500 border-t border-slate-100">Moving…</p>}
    </div>
  );
}
