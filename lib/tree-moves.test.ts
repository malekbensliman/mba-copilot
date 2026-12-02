import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMoves,
  canMoveFolderInto,
  cleanPath,
  folderNameError,
  foldersAfterMove,
  moveOutcome,
  planMoveDocument,
  planMoveFolder,
  planNewFolder,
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
    folder: 'Week 2',
  });
});

test('a document moves back to the top level', () => {
  assert.deepEqual(planMoveDocument(docs, 'a', ''), {
    moves: [{ document_id: 'a', filename: 'Case.pdf' }],
    folder: '',
  });
});

test('dropping a document where it already is changes nothing', () => {
  assert.deepEqual(planMoveDocument(docs, 'a', 'Week 1'), { moves: [], folder: 'Week 1' });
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
    folder: 'Week 2/Week 1',
  });
});

test('a subfolder moves to the top level', () => {
  assert.deepEqual(planMoveFolder(docs, 'Week 1/Readings', ''), {
    moves: [{ document_id: 'c', filename: 'Readings/Paper.pdf' }],
    folder: 'Readings',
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
    folder: 'Week 2/Week 1',
  });
});

test('renaming a folder renames the path of everything inside it', () => {
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Session 1'), {
    moves: [
      { document_id: 'a', filename: 'Session 1/Case.pdf' },
      { document_id: 'c', filename: 'Session 1/Readings/Paper.pdf' },
    ],
    folder: 'Session 1',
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
  assert.deepEqual(planRenameFolder(docs, 'Week 1', 'Week 1'), { moves: [], folder: 'Week 1' });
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

test('paths are cleaned the way the backend stores them', () => {
  assert.equal(cleanPath(' Week 1 / Case.pdf '), 'Week 1/Case.pdf');
  assert.equal(cleanPath('Week 1/Q1\\Q2.pdf'), 'Week 1/Q1-Q2.pdf');
  // Python's strip(), which the backend uses, also removes these; JavaScript's trim() doesn't.
  assert.equal(cleanPath('Week 1\x1f/Case.pdf\x85'), 'Week 1/Case.pdf');
  assert.equal(cleanPath('Week 1/Case.pdf'), 'Week 1/Case.pdf');
});

test('a path the backend would refuse cleans to null', () => {
  for (const path of ['', '  ', 'a//b.pdf', 'a/ /b.pdf', './a.pdf', 'a/../b.pdf', 'a/.']) {
    assert.equal(cleanPath(path), null, JSON.stringify(path));
  }
});

test('paths can be 512 characters long, counted the way the backend counts them', () => {
  assert.equal(cleanPath('x'.repeat(512)), 'x'.repeat(512));
  assert.equal(cleanPath('x'.repeat(513)), null);
  // An emoji is one character to Python but two to JavaScript's .length.
  assert.equal(cleanPath('😀'.repeat(512)), '😀'.repeat(512));
  assert.equal(cleanPath('😀'.repeat(513)), null);
});

// Stored before paths were cleaned: an untrimmed folder and a backslash in a file name.
const old = [
  { id: 'u', filename: 'Week 3 /Case.pdf' },
  { id: 'v', filename: 'Week 3 /Q1\\Q2.pdf' },
];

test('a backslash in an existing name no longer makes its folder unmovable', () => {
  assert.deepEqual(planMoveFolder(old, 'Week 3 ', 'Archive'), {
    moves: [
      { document_id: 'u', filename: 'Archive/Week 3/Case.pdf' },
      { document_id: 'v', filename: 'Archive/Week 3/Q1-Q2.pdf' },
    ],
    folder: 'Archive/Week 3',
  });
  assert.deepEqual(planMoveDocument(old, 'v', ''), {
    moves: [{ document_id: 'v', filename: 'Q1-Q2.pdf' }],
    folder: '',
  });
});

test('moves and renames send trimmed paths, the ones the backend keeps', () => {
  assert.deepEqual(planRenameFolder(old, 'Week 3 ', 'Week 3'), {
    moves: [
      { document_id: 'u', filename: 'Week 3/Case.pdf' },
      { document_id: 'v', filename: 'Week 3/Q1-Q2.pdf' },
    ],
    folder: 'Week 3',
  });
  // Dropped into the untrimmed folder, a document lands where a reload will show it.
  assert.deepEqual(planMoveDocument([...docs, ...old], 'b', 'Week 3 '), {
    moves: [{ document_id: 'b', filename: 'Week 3/Notes.md' }],
    folder: 'Week 3',
  });
  // Dropping a document where it already is still changes nothing.
  assert.deepEqual(planMoveDocument(old, 'u', 'Week 3 '), { moves: [], folder: 'Week 3 ' });
});

test('a move the backend would refuse as too long is refused before anything is sent', () => {
  const deep = [{ id: 'x', filename: `${'f'.repeat(300)}/${'n'.repeat(200)}.pdf` }];
  assert.deepEqual(planMoveFolder(deep, 'f'.repeat(300), 'Archive'), {
    error:
      `"${'n'.repeat(200)}.pdf" can't go there: full names, folders included, can be at most ` +
      "512 characters, and folder names can't be blank.",
  });
});

test('a new folder gets the cleaned path a document moved into it would get', () => {
  assert.deepEqual(planNewFolder(docs, [], 'Week 1', ' Drafts '), { folder: 'Week 1/Drafts' });
  assert.deepEqual(planNewFolder(docs, [], '', 'Drafts'), { folder: 'Drafts' });
  // Inside a folder saved before cleaning, it goes where the backend will put its documents.
  assert.deepEqual(planNewFolder(old, [], 'Week 3 ', 'Drafts'), { folder: 'Week 3/Drafts' });
});

test('a new folder is refused when the name is taken, bad or too long', () => {
  const taken = { error: 'A folder with that name is already there.' };
  assert.deepEqual(planNewFolder(docs, [], '', 'Week 1'), taken);
  assert.deepEqual(planNewFolder(docs, ['Drafts'], '', 'Drafts'), taken);
  assert.deepEqual(planNewFolder(docs, ['Term/Drafts'], '', 'Term'), taken);
  assert.deepEqual(planNewFolder(docs, [], '', 'a/b'), {
    error: 'Folder names can\'t contain "/" or "\\".',
  });
  const deep = Array(5).fill('d'.repeat(100)).join('/'); // 504 characters
  assert.deepEqual(planNewFolder(docs, [], deep, 'Drafts2'), { folder: `${deep}/Drafts2` });
  assert.deepEqual(planNewFolder(docs, [], deep, 'Drafts12'), {
    error:
      `"Drafts12" can't go there: full names, folders included, can be at most ` +
      "512 characters, and folder names can't be blank.",
  });
});

const sent = [
  { document_id: 'a', filename: 'Archive/Case.pdf' },
  { document_id: 'c', filename: 'Archive/Paper.pdf' },
  { document_id: 'd', filename: 'Archive/Other.pdf' },
];
const reload = 'Reload the page to see where your documents are.';

test('a move that saved everything has no message', () => {
  assert.deepEqual(moveOutcome(sent, true, { moved: ['a', 'c', 'd'], not_found: [], failed: [] }), {
    saved: sent,
    error: null,
  });
});

test('documents that failed are reported like those not found; the rest still count as moved', () => {
  assert.deepEqual(moveOutcome(sent, true, { moved: ['a'], not_found: ['c'], failed: ['d'] }), {
    saved: [sent[0]],
    error: `1 document was not found. 1 document couldn't be moved. ${reload}`,
  });
  assert.deepEqual(moveOutcome(sent, true, { moved: ['a'], not_found: [], failed: ['c', 'd'] }), {
    saved: [sent[0]],
    error: `2 documents couldn't be moved. ${reload}`,
  });
  assert.deepEqual(moveOutcome(sent, true, { moved: [], not_found: ['a', 'c', 'd'], failed: [] }), {
    saved: [],
    error: `3 documents were not found. ${reload}`,
  });
});

test('a document the reply leaves out counts as not moved', () => {
  assert.deepEqual(moveOutcome(sent, true, { moved: ['a', 'c'] }), {
    saved: sent.slice(0, 2),
    error: `1 document couldn't be moved. ${reload}`,
  });
});

test('a refused move reads as full sentences and saves nothing', () => {
  assert.deepEqual(moveOutcome(sent, false, { error: 'Backend request failed' }), {
    saved: [],
    error: `Backend request failed. ${reload}`,
  });
  assert.deepEqual(moveOutcome(sent, false, { detail: 'Invalid folder or file name.' }), {
    saved: [],
    error: `Invalid folder or file name. ${reload}`,
  });
  // FastAPI's validation errors put a list in `detail`; an unreadable reply has no body.
  for (const body of [{ detail: [{ msg: 'field required' }] }, {}, null]) {
    assert.deepEqual(moveOutcome(sent, false, body), { saved: [], error: `Moving failed. ${reload}` });
  }
});

test('saved moves give the documents their new paths', () => {
  const moved = applyMoves(docs, [{ document_id: 'b', filename: 'Week 2/Notes.md' }]);
  assert.deepEqual(moved.map((d) => d.filename), [
    'Week 1/Case.pdf',
    'Week 2/Notes.md',
    'Week 1/Readings/Paper.pdf',
    'Week 2/Case.pdf',
  ]);
  assert.equal(moved[0], docs[0]); // untouched documents stay the same objects
});

test('a folder its last document moves out of stays, as an empty folder', () => {
  const upload = [{ id: 'p', filename: 'Week 4/Slides/Deck.pptx' }, ...docs];
  assert.deepEqual(
    foldersAfterMove([], upload, [{ document_id: 'p', filename: 'Deck.pptx' }]),
    ['Week 4/Slides', 'Week 4'],
  );
  // A folder that still holds a document isn't added.
  assert.deepEqual(
    foldersAfterMove([], docs, [{ document_id: 'c', filename: 'Paper.pdf' }]),
    ['Week 1/Readings'],
  );
  // Nor is one already in the list.
  assert.deepEqual(
    foldersAfterMove(['Week 2'], docs, [{ document_id: 'd', filename: 'Case.pdf' }]),
    ['Week 2'],
  );
});

test('only the moves that were saved can empty a folder', () => {
  // Both of Week 1's documents were sent, but only Case.pdf moved: Week 1 isn't empty.
  assert.deepEqual(foldersAfterMove([], docs, [{ document_id: 'a', filename: 'Case.pdf' }]), []);
});

test('a moved or renamed folder takes its empty subfolders along and is not left behind', () => {
  const term = [{ id: 't', filename: 'Term/Week 1/Case.pdf' }];
  assert.deepEqual(
    foldersAfterMove(['Term/Week 1/Drafts'], term, [{ document_id: 't', filename: 'Week 1/Case.pdf' }], {
      from: 'Term/Week 1',
      to: 'Week 1',
    }),
    ['Week 1/Drafts', 'Term'],
  );
  assert.deepEqual(
    foldersAfterMove(['Week 1/Empty'], docs, [
      { document_id: 'a', filename: 'Session 1/Case.pdf' },
      { document_id: 'c', filename: 'Session 1/Readings/Paper.pdf' },
    ], { from: 'Week 1', to: 'Session 1' }),
    ['Session 1/Empty'],
  );
});

test('a folder can be dropped anywhere but into itself or its own subfolders', () => {
  assert.equal(canMoveFolderInto('Week 1', 'Week 1'), false);
  assert.equal(canMoveFolderInto('Week 1', 'Week 1/Readings'), false);
  assert.equal(canMoveFolderInto('Week 1', 'Week 10'), true);
  assert.equal(canMoveFolderInto('Week 1', 'Week 2'), true);
  assert.equal(canMoveFolderInto('Week 1/Readings', 'Week 1'), true);
  assert.equal(canMoveFolderInto('Week 1', ''), true);
});
