import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOB_UPLOAD_ERROR_MESSAGE, blobPathnameFromUrl } from './blob.ts';

test('blobPathnameFromUrl returns the pathname of a private blob URL', () => {
  assert.equal(
    blobPathnameFromUrl('https://abc.private.blob.vercel-storage.com/chunk-part-1-123-xyz'),
    'chunk-part-1-123-xyz',
  );
});

test('blobPathnameFromUrl decodes the pathname, as presignUrl expects', () => {
  assert.equal(
    blobPathnameFromUrl('https://abc.private.blob.vercel-storage.com/folder/a%20b.pdf'),
    'folder/a b.pdf',
  );
});

test('blobPathnameFromUrl rejects other hosts, plain http and non-URLs', () => {
  for (const url of [
    'https://evil.example.com/x',
    'http://abc.private.blob.vercel-storage.com/x',
    'https://blob.vercel-storage.com.evil.com/x',
    'not a url',
  ]) {
    assert.throws(() => blobPathnameFromUrl(url), /Not a Vercel Blob URL/, url);
  }
});

test('the part-upload message tells the student to use a Private, connected store', () => {
  assert.match(BLOB_UPLOAD_ERROR_MESSAGE, /Private/);
  assert.match(BLOB_UPLOAD_ERROR_MESSAGE, /connect/i);
  assert.match(BLOB_UPLOAD_ERROR_MESSAGE, /Logs/);
});

test('the part-upload message never suggests copying a Blob token', () => {
  // The SDK's own errors say "set BLOB_READ_WRITE_TOKEN"; students must connect the store instead.
  assert.doesNotMatch(BLOB_UPLOAD_ERROR_MESSAGE, /token/i);
});
