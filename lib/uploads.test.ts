import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIdList, replaceIdsFor, uploadPath, withUploadedDocument } from './uploads.ts';

test('an upload is stored at its folder path, cleaned like every other path', () => {
  assert.equal(uploadPath('Week 1/Case.pdf', 'Case.pdf'), 'Week 1/Case.pdf');
  // Dropped files can carry a leading "./" or "/".
  assert.equal(uploadPath('./Case.pdf', 'Case.pdf'), 'Case.pdf');
  assert.equal(uploadPath('/Week 1/Case.pdf', 'Case.pdf'), 'Week 1/Case.pdf');
  assert.equal(uploadPath('', 'Case.pdf'), 'Case.pdf');
  assert.equal(uploadPath('Week 1 /Q1\\Q2.pdf', 'Q1\\Q2.pdf'), 'Week 1/Q1-Q2.pdf');
});

test('an upload whose folder path cannot be used goes to the top level, or is refused', () => {
  assert.equal(uploadPath(' /Case.pdf', 'Case.pdf'), 'Case.pdf');
  assert.equal(uploadPath('..', '..'), null);
});

const docs = [
  { id: 'a', filename: 'Week 1/Case.pdf' },
  { id: 'b', filename: 'Case.pdf' },
  { id: 'd', filename: 'Week 10/Case.pdf' },
];

test('an upload replaces exactly the documents the browser shows at its path', () => {
  assert.deepEqual(replaceIdsFor(docs, 'Week 1/Case.pdf'), ['a']);
  assert.deepEqual(replaceIdsFor(docs, 'Case.pdf'), ['b']);
  assert.deepEqual(replaceIdsFor(docs, 'Week 1/New.pdf'), []);
  assert.deepEqual(replaceIdsFor([...docs, { id: 'e', filename: 'Case.pdf' }], 'Case.pdf'), ['b', 'e']);
});

test('a document that just moved away is not replaced', () => {
  // The backend can still list it at its old path for a moment; the browser can't.
  const moved = [{ id: 'a', filename: 'Archive/Case.pdf' }];
  assert.deepEqual(replaceIdsFor(moved, 'Week 1/Case.pdf'), []);
});

test('a document stored before paths were cleaned is replaced by its re-upload', () => {
  assert.deepEqual(replaceIdsFor([{ id: 'u', filename: 'Week 3 /Case.pdf' }], 'Week 3/Case.pdf'), ['u']);
});

test('after an upload the list drops the documents it replaced and shows the new one', () => {
  const uploaded = { id: 'n', filename: 'Week 1/Case.pdf' };
  assert.deepEqual(withUploadedDocument(docs, uploaded, ['a']), [docs[1], docs[2], uploaded]);
  // One the backend didn't replace stays, so the list matches what a reload shows.
  const arrived = { id: 'z', filename: 'Week 1/Case.pdf' };
  assert.deepEqual(withUploadedDocument([...docs, arrived], uploaded, ['a']), [
    docs[1],
    docs[2],
    arrived,
    uploaded,
  ]);
  // Never listed twice.
  assert.deepEqual(withUploadedDocument([uploaded], uploaded, []), [uploaded]);
});

test('replace_ids must be a list of document IDs', () => {
  assert.equal(isIdList(['a', 'b']), true);
  assert.equal(isIdList([]), true);
  for (const bad of [undefined, null, 'a', [1], [''], [' '], [null], { 0: 'a' }]) {
    assert.equal(isIdList(bad), false, JSON.stringify(bad));
  }
});
