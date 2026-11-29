# File tree: create folders and reorganize documents — design

**Status:** approved by Malek on 2026-11-28, after PR #19 merged. Small change: short design.

## Why

Students find the document tree hard to use. Folders only appear when a whole folder is
uploaded, and nothing can be created, renamed or moved. Unticking also has three gaps where
an unticked document is still searched: unticking everything searches everything, a reload
re-ticks everything, and a same-name re-upload leaves a stale ID that makes the page think
everything is ticked.

## Goals

- Create folders, at the top level or inside a folder.
- Rename folders.
- Move documents and whole folders by drag and drop, into a folder or back to the top level.
- An unticked document is never searched: the selection survives reloads, nothing ticked
  means no document is searched, and stale IDs can't drop the filter.

**Non-goals:** renaming documents, multi-select moves, uploading straight into a folder,
touch-screen drag and drop.

## Approaches

1. **The folder path stays in each document's stored name (chosen).** The tree is already
   built from the `/` path in each document's `filename`. A move rewrites that name on every
   chunk with one Pinecone call per document,
   `update(filter={"document_id": {"$eq": id}}, set_metadata={"filename": new})`. Probed on
   the real serverless index on 2026-11-28: a dry run matched 1 record, the update matched 1,
   and the new name was readable within seconds. No new storage; works on every device.
2. A folder file in Blob storage would also sync empty folders, but it is a second record to
   keep consistent with Pinecone, and overwritten blobs can be served stale.
3. A browser-only tree loses the organisation on another device.

## Design

- **Backend:** `POST /backend/documents/move` takes `{"moves": [{"document_id", "filename"}]}`.
  It validates every path before writing anything (non-empty segments, no `.` or `..`, no
  backslash, at most 512 characters) and returns `{"moved": [...], "not_found": [...]}`.
  Errors are logged and returned as clean messages.
- **Chat:** `document_ids: []` means "no documents", so retrieval is skipped; a missing value
  still means all documents.
- **Empty folders:** a new folder with no documents is kept in the browser (localStorage) and
  shown in the tree until a document is moved in. Renaming, moving or deleting it updates that
  list.
- **Name collisions:** a move that would give two documents the same path is refused with a
  message, and nothing is written.
- **Selection:** the page stores the *unticked* document IDs in localStorage. New uploads
  start ticked, reloads keep what was unticked, and the chat filter is computed only from the
  documents that exist now.
- **UI:** a "New folder" button in the tree; hover actions on a folder (new subfolder, rename,
  delete); drag a document or folder onto a folder, or onto a "top level" strip shown while
  dragging. The tree updates once the backend confirms.

## Left to the builder

Exact visuals, the inline-input behavior, and error copy.
