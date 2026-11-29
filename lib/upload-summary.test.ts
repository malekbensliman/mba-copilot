import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOB_UPLOAD_ERROR_MESSAGE } from './blob.ts';
import { summarizeUploads } from './upload-summary.ts';

test('all files uploaded: a success line and no error', () => {
  assert.deepEqual(
    summarizeUploads({ successCount: 2, failCount: 0, folderName: null, firstFailure: null }),
    { status: '✓ Uploaded 2 files', error: null },
  );
  assert.equal(
    summarizeUploads({ successCount: 1, failCount: 0, folderName: 'Notes', firstFailure: null })
      .status,
    '✓ Uploaded folder "Notes" (1 file)',
  );
});

test('a failed file shows its reason, not just a count', () => {
  const summary = summarizeUploads({
    successCount: 0,
    failCount: 1,
    folderName: null,
    firstFailure: { filename: 'big.pdf', message: BLOB_UPLOAD_ERROR_MESSAGE },
  });
  assert.equal(summary.status, '✗ 1 failed');
  assert.equal(summary.error, `Couldn't upload big.pdf: ${BLOB_UPLOAD_ERROR_MESSAGE}`);
});

test('several failures name the first one and how many failed', () => {
  const summary = summarizeUploads({
    successCount: 3,
    failCount: 2,
    folderName: 'Notes',
    firstFailure: { filename: 'a.pdf', message: 'Failed to extract the document.' },
  });
  assert.equal(summary.status, '✓ Folder "Notes": 3 uploaded, ✗ 2 failed');
  assert.equal(summary.error, "Couldn't upload 2 files. a.pdf: Failed to extract the document.");
});
