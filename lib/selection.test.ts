import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deselectedOf, restoreSelection, retrievalScope, scopeLabel } from './selection.ts';

test('every document ticked: no filter, so the search covers all of them', () => {
  assert.equal(retrievalScope(['a', 'b'], ['a', 'b'], true), undefined);
});

test('some documents ticked: only those are searched', () => {
  assert.deepEqual(retrievalScope(['a'], ['a', 'b'], true), ['a']);
});

test('nothing ticked: no documents are searched', () => {
  assert.deepEqual(retrievalScope([], ['a', 'b'], true), []);
});

test('a stale id cannot make the page think everything is ticked', () => {
  // b-old was replaced by a same-name re-upload (b-new); c is unticked.
  assert.deepEqual(
    retrievalScope(['a', 'b-old', 'b-new'], ['a', 'c', 'b-new'], true),
    ['a', 'b-new'],
  );
});

test('before the document list loads, nothing may be asked: the ticks are unknown', () => {
  assert.equal(retrievalScope([], [], false), null);
});

test('with no documents at all, nothing is narrowed', () => {
  assert.equal(retrievalScope([], [], true), undefined);
});

test('the scope label says what will be searched', () => {
  assert.equal(scopeLabel(['a', 'b'], ['a', 'b'], true), 'all documents');
  assert.equal(scopeLabel([], ['a'], true), 'no documents');
  assert.equal(scopeLabel(['a'], ['a', 'b'], true), '1 selected document');
  assert.equal(scopeLabel(['a', 'b'], ['a', 'b', 'c'], true), '2 selected documents');
  assert.equal(scopeLabel([], [], false), 'your documents');
});

test('a reload ticks every document except the ones the student unticked', () => {
  assert.deepEqual(restoreSelection(['a', 'b', 'c'], ['b', 'gone']), ['a', 'c']);
});

test('only current documents are remembered as unticked', () => {
  assert.deepEqual(deselectedOf(['a', 'b', 'c'], ['a', 'stale']), ['b', 'c']);
});
