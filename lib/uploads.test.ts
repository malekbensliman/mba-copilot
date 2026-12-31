import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  againIfReplyLost,
  embedOrDiscard,
  isIdList,
  replaceIdsFor,
  uploadPath,
  withUploadedDocument,
} from './uploads.ts';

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

test('an upload replaces the document at exactly its path, not a look-alike', () => {
  const lookAlikes = [
    { id: 'a', filename: 'Week 1/a.pdf' },
    { id: 'u', filename: 'Week 1 /a.pdf' },
    { id: 'q', filename: 'Q1-Q2.pdf' },
    { id: 'r', filename: 'Q1\\Q2.pdf' },
  ];
  assert.deepEqual(replaceIdsFor(lookAlikes, 'Week 1/a.pdf'), ['a']);
  assert.deepEqual(replaceIdsFor(lookAlikes, 'Q1-Q2.pdf'), ['q']);
});

test('with none at exactly its path, an upload replaces a lone old uncleaned copy', () => {
  assert.deepEqual(replaceIdsFor([{ id: 'u', filename: 'Week 3 /Case.pdf' }], 'Week 3/Case.pdf'), ['u']);
  assert.deepEqual(replaceIdsFor([{ id: 'r', filename: 'Q1\\Q2.pdf' }], 'Q1-Q2.pdf'), ['r']);
  // Copies at that one old path go together, like copies at the exact path.
  const copies = [
    { id: 'u', filename: 'Week 3 /Case.pdf' },
    { id: 'v', filename: 'Week 3 /Case.pdf' },
  ];
  assert.deepEqual(replaceIdsFor(copies, 'Week 3/Case.pdf'), ['u', 'v']);
  // Different old paths that look alike: there's no telling which one the upload replaces.
  const ambiguous = [
    { id: 'u', filename: 'Week 3 /Case.pdf' },
    { id: 'w', filename: ' Week 3/Case.pdf' },
  ];
  assert.deepEqual(replaceIdsFor(ambiguous, 'Week 3/Case.pdf'), []);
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

const rateLimited = async () => {
  throw new Error('Rate limit reached');
};

test('an upload that is indexed in full is kept', async () => {
  let discarded = 0;
  await embedOrDiscard(async () => {}, async () => {
    discarded++;
  });
  assert.equal(discarded, 0);
});

test('an upload whose indexing fails partway is discarded, and its own error shows', async () => {
  let discarded = 0;
  await assert.rejects(
    embedOrDiscard(rateLimited, async () => {
      discarded++;
    }),
    { message: 'Rate limit reached' },
  );
  assert.equal(discarded, 1);
});

test('a clean-up that fails is ignored: the indexing error still shows', async () => {
  const offline = async () => {
    throw new Error('Failed to fetch');
  };
  await assert.rejects(embedOrDiscard(rateLimited, offline), { message: 'Rate limit reached' });
  const throwsAtOnce = () => {
    throw new Error('Failed to fetch');
  };
  await assert.rejects(embedOrDiscard(rateLimited, throwsAtOnce), { message: 'Rate limit reached' });
});

test('a lost reply is asked for again, once; an error the server sent is not', async () => {
  const run = async (...results: Array<Error | string>) => {
    let calls = 0;
    const outcome = await againIfReplyLost(async () => {
      const result = results[calls++];
      if (result instanceof Error) throw result;
      return result;
    }).catch((err: Error) => err.message);
    return [outcome, calls];
  };

  assert.deepEqual(await run('read'), ['read', 1]);
  assert.deepEqual(await run(new TypeError('Failed to fetch'), 'read'), ['read', 2]);
  assert.deepEqual(await run(new TypeError('a'), new TypeError('b')), ['b', 2]);
  assert.deepEqual(await run(new Error('No text')), ['No text', 1]);
});
