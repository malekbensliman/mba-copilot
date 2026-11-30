import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  folderNameError,
  planMoveDocument,
  planMoveFolder,
  planRenameFolder,
  rebaseFolderPaths,
  removeFolderPaths,
} from './tree-moves.ts';

const docs = [
  { id: 'a', filename: 'Week 1/Case.pdf' },
  { id: 'b', filename: 'Notes.md' },
  { id: 'c', filename: 'Week 1/Readings/Paper.pdf' },
  { id: 'd', filename: 'Week 2/Case.pdf' },
];

test('a document moves into a folder, keeping its name', () => {
  assert.deepEqual(planMoveDocument(docs, 'b', 'Week 2'), {
    moves: [{ document_id: 'b', filename: 'Week 2/Notes.md' }],
  });
});

test('a document moves back to the top level', () => {
  assert.deepEqual(planMoveDocument(docs, 'a', ''), {
    moves: [{ document_id: 'a', filename: 'Case.pdf' }],
  });
});

test('dropping a document where it already is changes nothing', () => {
  assert.deepEqual(planMoveDocument(docs, 'a', 'Week 1'), { moves: [] });
});

test('a move that would give two documents the same path is refused', () => {
  assert.deepEqual(planMoveDocument(docs, 'a', 'Week 2'), {
    error: 'A document named "Case.pdf" is already in "Week 2".',
  });
  assert.deepEqual(
    planMoveDocument([...docs, { id: 'e', filename: 'Case.pdf' }], 'a', ''),
    { error: 'A document named "Case.pdf" is already at the top level.' },
  );
});

test('a folder moves into another folder with everything inside it', () => {
  assert.deepEqual(planMoveFolder(docs, 'Week 1', 'Week 2'), {
    moves: [
      { document_id: 'a', filename: 'Week 2/Week 1/Case.pdf' },
      { document_id: 'c', filename: 'Week 2/Week 1/Readings/Paper.pdf' },
    ],
  });
});

test('a subfolder moves to the top level', () => {
  assert.deepEqual(planMoveFolder(docs, 'Week 1/Readings', ''), {
    moves: [{ document_id: 'c', filename: 'Readings/Paper.pdf' }],
  });
});

test('a folder cannot move into itself or one of its subfolders', () => {
  const refused = { error: "A folder can't be moved into itself." };
  assert.deepEqual(planMoveFolder(docs, 'Week 1', 'Week 1'), refused);
  assert.deepEqual(planMoveFolder(docs, 'Week 1', 'Week 1/Readings'), refused);
});

test('a folder name that merely starts the same is a different folder', () => {
  const tens = [...docs, { id: 'x', filename: 'Week 10/Slides.pptx' }];
  assert.deepEqual(planMoveFolder(tens, 'Week 1', 'Week 2'), {
    moves: [
      { document_id: 'a', filename: 'Week 2/Week 1/Case.pdf' },
      { document_id: 'c', filename: 'Week 2/Week 1/Readings/Paper.pdf' },
    ],
  });
});

test('renaming a folder renames the path of everything inside it', () => {
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Session 1'), {
    moves: [
      { document_id: 'a', filename: 'Session 1/Case.pdf' },
      { document_id: 'c', filename: 'Session 1/Readings/Paper.pdf' },
    ],
  });
});

test('a rename onto an existing folder is refused instead of merging the two', () => {
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Week 2'), {
    error: 'A folder named "Week 2" is already at the top level.',
  });
  // An empty folder the student created counts too.
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Drafts', ['Drafts']), {
    error: 'A folder named "Drafts" is already at the top level.',
  });
});

test('a folder move onto a same-named folder is refused instead of merging', () => {
  const withArchive = [...docs, { id: 'e', filename: 'Archive/Week 1/Old.pdf' }];
  assert.deepEqual(planMoveFolder(withArchive, 'Week 1', 'Archive'), {
    error: 'A folder named "Week 1" is already in "Archive".',
  });
});

test('renaming a folder to its own name changes nothing', () => {
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Week 1'), { moves: [] });
});

test('a rename with a bad name is refused', () => {
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'a/b'), {
    error: 'Folder names can\'t contain "/" or "\\".',
  });
});

test('folder names are checked', () => {
  assert.equal(folderNameError('  '), 'Give the folder a name.');
  assert.equal(folderNameError('..'), 'That name is reserved.');
  assert.equal(folderNameError('a\\b'), 'Folder names can\'t contain "/" or "\\".');
  assert.equal(folderNameError('x'.repeat(101)), 'Folder names can be at most 100 characters.');
  assert.equal(folderNameError('Week 3'), null);
});

test('empty folders follow a renamed or moved parent, and go with a deleted one', () => {
  assert.deepEqual(
    rebaseFolderPaths(['Empty', 'Week 1', 'Week 1/Empty', 'Week 10'], 'Week 1', 'Session 1'),
    ['Empty', 'Session 1', 'Session 1/Empty', 'Week 10'],
  );
  assert.deepEqual(removeFolderPaths(['Week 1', 'Week 1/Empty', 'Week 10'], 'Week 1'), ['Week 10']);
});
