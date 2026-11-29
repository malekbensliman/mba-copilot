import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deselectedOf, restoreSelection, retrievalScope, scopeLabel } from './selection.ts';

test('every document ticked: no filter, so the search covers all of them', () => {
  assert.equal(retrievalScope(['a', 'b'], ['a', 'b']), undefined);
});

test('some documents ticked: only those are searched', () => {
  assert.deepEqual(retrievalScope(['a'], ['a', 'b']), ['a']);
});

test('nothing ticked: no documents are searched', () => {
  assert.deepEqual(retrievalScope([], ['a', 'b']), []);
});

test('a stale id cannot make the page think everything is ticked', () => {
  // b-old was replaced by a same-name re-upload (b-new); c is unticked.
  assert.deepEqual(retrievalScope(['a', 'b-old', 'b-new'], ['a', 'c', 'b-new']), ['a', 'b-new']);
});

test('before the documents load, the search is not narrowed', () => {
  assert.equal(retrievalScope([], []), undefined);
});

test('the scope label says what will be searched', () => {
  assert.equal(scopeLabel(['a', 'b'], ['a', 'b']), 'all documents');
  assert.equal(scopeLabel([], ['a']), 'no documents');
  assert.equal(scopeLabel(['a'], ['a', 'b']), '1 selected document');
  assert.equal(scopeLabel(['a', 'b'], ['a', 'b', 'c']), '2 selected documents');
});

test('a reload ticks every document except the ones the student unticked', () => {
  assert.deepEqual(restoreSelection(['a', 'b', 'c'], ['b', 'gone']), ['a', 'c']);
});

test('only current documents are remembered as unticked', () => {
  assert.deepEqual(deselectedOf(['a', 'b', 'c'], ['a', 'stale']), ['b', 'c']);
});
