# File tree: create folders and reorganize documents — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students can create, rename and move folders and documents in the sidebar tree, and an unticked document is never searched.

**Architecture:** The folder path stays in each document's `filename` metadata. A move rewrites it on every chunk with one Pinecone update-by-filter call per document, through a new `POST /backend/documents/move`. Pure helpers in `lib/` plan moves and selections (unit-tested); the tree component and the page only wire them to the UI, localStorage and the backend.

**Tech Stack:** FastAPI + pinecone 10.3 (`index.update(filter=…, set_metadata=…)`), Next.js 16 / React 19, `node --test` for `lib/`.

**Spec:** `docs/superpowers/specs/2026-11-28-file-tree-folders-design.md`

## Global Constraints

- Paths: segments non-empty after trimming, never `.` or `..`, no backslash, whole path ≤ 512 characters. The backend validates every move before writing any.
- Pinecone writes go by `document_id` only: `update(filter={"document_id": {"$eq": id}}, set_metadata={"filename": path})`.
- `document_ids: []` means no documents (skip retrieval); a missing value means all documents.
- Never return raw tracebacks: log server-side, return a clean message.
- localStorage keys: `mba-copilot:deselected-documents` (unticked IDs), `mba-copilot:folders` (empty folders).
- Python: ruff (google docstrings, line length 100) and ty. TypeScript: eslint; `lib/` helpers import siblings with the `.ts` extension so `node --test` runs them.
- Python tests run hermetically (mise injects the real `.env`): `env AUTH_SECRET=ci-placeholder-secret AUTH_PASSWORD=ci OPENAI_API_KEY=sk-ci-placeholder OPENAI_BASE_URL=https://api.openai.com/v1 PINECONE_API_KEY=ci-placeholder PINECONE_INDEX=ci "$(mise which uv)" run pytest -q` (below: `PYTEST`).

## Review Focus

1. Dropping a folder onto itself or one of its subfolders is refused and nothing is sent (Task 3 test).
2. A move or rename that would give two documents the same path is refused and nothing is written (Task 3 tests).
3. With nothing ticked, the chat answers without sources and Pinecone never receives `$in: []` (Task 1 and Task 2 tests).
4. After a reload, unticked documents stay unticked, a new upload arrives ticked, and a deleted document's ID can't linger in the filter (Task 2 tests).
5. The backend rejects `..`, empty segments and backslashes even if the browser sends them (Task 1 test).

---

### Task 1: Backend — move endpoint, and "no documents" in chat

**Files:**
- Modify: `serverless/backend/index.py` (helpers near `delete_document`; models and route near the other document routes; one guard in `chat`)
- Create: `tests/test_document_moves.py`

**Interfaces:**
- Produces: `clean_document_path(path: str) -> str` (raises `ValueError`); `move_document(document_id: str, filename: str) -> int` (matched record count); models `DocumentMove(document_id: str, filename: str)` and `MoveRequest(moves: list[DocumentMove])`; route `POST /documents/move` → `{"moved": list[str], "not_found": list[str]}`, 400 `"Invalid folder or file name."`, 500 `"Failed to move documents."`.

- [ ] **Step 1: Write the failing tests** in `tests/test_document_moves.py` with a `FakeUpdateIndex` whose `update(**kwargs)` records kwargs and returns `SimpleNamespace(matched_records=matched.get(doc_id, 0))`:

```python
def test_move_document_renames_every_chunk_by_document_filter():
    # FakeUpdateIndex({"doc_1": 12}) patched in as get_pinecone_index
    assert backend.move_document("doc_1", "Week 1/Case.pdf") == 12
    assert fake.update_calls == [
        {"filter": {"document_id": {"$eq": "doc_1"}}, "set_metadata": {"filename": "Week 1/Case.pdf"}}
    ]

def test_move_documents_reports_moved_and_not_found():
    # moves doc_1 → "A/x.pdf" (matches 3) and doc_gone → "A/y.pdf" (matches 0)
    assert result == {"moved": ["doc_1"], "not_found": ["doc_gone"]}

@pytest.mark.parametrize("bad", ["", "  ", "a//b.pdf", "../a.pdf", "a/./b.pdf", "a\\b.pdf", "/a.pdf", "a/", "x" * 513])
def test_move_documents_rejects_bad_paths_before_writing(bad):
    # a valid move first, then the bad one
    assert exc.value.status_code == 400
    assert fake.update_calls == []

def test_move_documents_failure_returns_clean_error():
    # update raises RuntimeError("internals")
    assert exc.value.status_code == 500 and exc.value.detail == "Failed to move documents."

def test_chat_with_no_documents_selected_skips_retrieval():
    # generate_embedding and query_similar raise if called; generate_answer returns "answer"
    response = asyncio.run(backend.chat(backend.ChatRequest(message="hi", document_ids=[])))
    assert response.answer == "answer" and response.sources == []
```

- [ ] **Step 2: Run** `PYTEST tests/test_document_moves.py`. Expected: FAIL (`AttributeError: … has no attribute 'move_document'`).
- [ ] **Step 3: Implement** the interfaces above. `move_documents` cleans every path first (any `ValueError` → 400), then calls `move_document` per move; a count of 0 goes to `not_found`. In `chat`, when `request.document_ids == []`, skip `generate_embedding` and `query_similar` (`similar = []`).
- [ ] **Step 4: Run** `PYTEST` (whole suite), `uv run ruff check .`, `uv run ruff format --check .`, `uv run ty check`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: backend moves documents between folders; an empty selection searches nothing`.

### Task 2: Selection that survives reloads and never leaks unticked documents

**Files:**
- Create: `lib/selection.ts`, `lib/selection.test.ts`
- Modify: `app/page.tsx` (`fetchDocuments`, the chat request body, `searchScope`, the input placeholder, a `changeSelection` wrapper passed to the tree)

**Interfaces:**
- Produces (all `readonly string[]` in, new arrays out): `retrievalScope(selectedIds, documentIds): string[] | undefined`; `scopeLabel(selectedIds, documentIds): string`; `restoreSelection(documentIds, deselectedIds): string[]`; `deselectedOf(documentIds, selectedIds): string[]`; `DESELECTED_KEY = 'mba-copilot:deselected-documents'`.

- [ ] **Step 1: Write the failing tests:**

```ts
assert.equal(retrievalScope(['a', 'b'], ['a', 'b']), undefined);            // all ticked: search all
assert.deepEqual(retrievalScope(['a'], ['a', 'b']), ['a']);                  // some ticked
assert.deepEqual(retrievalScope([], ['a', 'b']), []);                        // nothing ticked: no documents
assert.deepEqual(retrievalScope(['a', 'b-old', 'b-new'], ['a', 'c', 'b-new']), ['a', 'b-new']); // stale id
assert.equal(retrievalScope([], []), undefined);                             // documents not loaded yet
assert.equal(scopeLabel(['a', 'b'], ['a', 'b']), 'all documents');
assert.equal(scopeLabel([], ['a']), 'no documents');
assert.equal(scopeLabel(['a'], ['a', 'b']), '1 selected document');
assert.equal(scopeLabel(['a', 'b'], ['a', 'b', 'c']), '2 selected documents');
assert.deepEqual(restoreSelection(['a', 'b', 'c'], ['b', 'gone']), ['a', 'c']);
assert.deepEqual(deselectedOf(['a', 'b', 'c'], ['a', 'stale']), ['b', 'c']);
```

- [ ] **Step 2: Run** `npm run test:js`. Expected: FAIL (module `lib/selection.ts` not found).
- [ ] **Step 3: Implement `lib/selection.ts`**, then wire the page: `fetchDocuments` ticks `restoreSelection(ids, stored)`; every user change goes through `changeSelection(ids)`, which sets state and stores `deselectedOf(currentIds, ids)`; the chat body sends `retrievalScope(...)`; the label uses `scopeLabel(...)`; with no documents ticked the placeholder asks the student to tick one. Store writes only happen on a user change, so the empty first render can't wipe the stored list.
- [ ] **Step 4: Run** `npm run test:js`, `npm run lint`. Expected: pass.
- [ ] **Step 5: Commit** `fix: remember unticked documents and never search them`.

### Task 3: Move planning helpers

**Files:**
- Create: `lib/tree-moves.ts`, `lib/tree-moves.test.ts`

**Interfaces:**
- Produces: `interface DocMove { document_id: string; filename: string }`; `type MovePlan = { moves: DocMove[] } | { error: string }`; `interface DocRef { id: string; filename: string }`; `folderNameError(name: string): string | null`; `planMoveDocument(docs: readonly DocRef[], documentId: string, targetFolder: string): MovePlan` (`''` = top level); `planMoveFolder(docs, folderPath: string, targetFolder: string): MovePlan`; `planRenameFolder(docs, folderPath: string, newName: string): MovePlan`; `rebaseFolderPaths(paths: readonly string[], from: string, to: string): string[]`; `removeFolderPaths(paths: readonly string[], folderPath: string): string[]`.

- [ ] **Step 1: Write the failing tests** with `docs = [{id:'a',filename:'Week 1/Case.pdf'},{id:'b',filename:'Notes.md'},{id:'c',filename:'Week 1/Readings/Paper.pdf'},{id:'d',filename:'Week 2/Case.pdf'}]`:

```ts
assert.deepEqual(planMoveDocument(docs, 'b', 'Week 2'), { moves: [{ document_id: 'b', filename: 'Week 2/Notes.md' }] });
assert.deepEqual(planMoveDocument(docs, 'a', ''), { moves: [{ document_id: 'a', filename: 'Case.pdf' }] });
assert.deepEqual(planMoveDocument(docs, 'a', 'Week 1'), { moves: [] });
assert.deepEqual(planMoveDocument(docs, 'a', 'Week 2'), { error: 'A document named "Case.pdf" is already in "Week 2".' });
assert.deepEqual(planMoveFolder(docs, 'Week 1', 'Week 2'), { moves: [
  { document_id: 'a', filename: 'Week 2/Week 1/Case.pdf' },
  { document_id: 'c', filename: 'Week 2/Week 1/Readings/Paper.pdf' }] });
assert.deepEqual(planMoveFolder(docs, 'Week 1/Readings', ''), { moves: [{ document_id: 'c', filename: 'Readings/Paper.pdf' }] });
assert.deepEqual(planMoveFolder(docs, 'Week 1', 'Week 1/Readings'), { error: "A folder can't be moved into itself." });
assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Session 1'), { moves: [
  { document_id: 'a', filename: 'Session 1/Case.pdf' },
  { document_id: 'c', filename: 'Session 1/Readings/Paper.pdf' }] });
assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Week 2'), { error: 'A document named "Case.pdf" is already in "Week 2".' });
assert.deepEqual(planRenameFolder(docs, 'Week 1', 'a/b'), { error: 'Folder names can\'t contain "/" or "\\".' });
assert.equal(folderNameError('  '), 'Give the folder a name.');
assert.equal(folderNameError('..'), 'That name is reserved.');
assert.equal(folderNameError('Week 3'), null);
assert.deepEqual(rebaseFolderPaths(['Empty', 'Week 1/Empty', 'Week 10'], 'Week 1', 'Session 1'), ['Empty', 'Session 1/Empty', 'Week 10']);
assert.deepEqual(removeFolderPaths(['Week 1', 'Week 1/Empty', 'Week 10'], 'Week 1'), ['Week 10']);
```

A collision at the top level reads `A document named "x" is already at the top level.`

- [ ] **Step 2: Run** `npm run test:js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `lib/tree-moves.ts`.** Plans compute every new path first, drop no-op moves, then refuse if any two documents would share a path; `'Week 1'` must not match `'Week 10'` (prefix + `/`).
- [ ] **Step 4: Run** `npm run test:js`. Expected: pass.
- [ ] **Step 5: Commit** `feat: plan folder moves, renames and collisions in a tested helper`.

### Task 4: Tree UI — new folder, rename, drag and drop

**Files:**
- Modify: `app/components/DocumentTree.tsx`, `app/page.tsx`

**Interfaces:**
- Consumes: Task 3's helpers; Task 2's `changeSelection`; `POST /api/backend/documents/move`.
- Produces: `DocumentTree` props `folders: string[]`, `onFoldersChange(paths: string[]): void`, `onMove(moves: DocMove[]): Promise<string | null>` (an error message, or null on success).

- [ ] **Step 1: Page.** Keep `folders` in state, loaded from and saved to `mba-copilot:folders`. `moveDocuments(moves)` POSTs `{moves}`; on success it rewrites those documents' `filename` in state and returns null; `not_found` or a failure returns a message. Render the tree whenever there are documents or folders.
- [ ] **Step 2: Tree.** Build folder nodes from document paths plus `folders`. Add a "New folder" button, and on each folder hover actions for new subfolder, rename (inline input, Enter saves, Escape cancels) and delete. Make document and folder rows draggable onto folder rows and onto a "Move to top level" strip shown while dragging. Each action asks Task 3 for a plan, shows `error` inline, otherwise calls `onMove` and updates `folders` (`rebaseFolderPaths` / `removeFolderPaths`).
- [ ] **Step 3: Verify** `npm run lint`, `npm run build`, `npm test` (with the `PYTEST` environment). Expected: all pass.
- [ ] **Step 4: Commit** `feat: create, rename and drag folders and documents in the sidebar`.
