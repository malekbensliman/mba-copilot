/** Result of one upload batch, as the page counts it. */
export interface UploadOutcome {
  successCount: number;
  failCount: number;
  /** Set when the batch was a folder upload. */
  folderName: string | null;
  /** The first file that failed and why. */
  firstFailure: { filename: string; message: string } | null;
}

const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * The status line and, when something failed, the error the page shows after a batch.
 * The error carries the first failure's reason, so a student whose Blob store is set up
 * wrong sees what to fix instead of only a count.
 */
export function summarizeUploads(outcome: UploadOutcome): { status: string; error: string | null } {
  const { successCount, failCount, folderName, firstFailure } = outcome;
  const folder = folderName ? `Folder "${folderName}": ` : '';

  let status: string;
  if (failCount === 0) {
    status = folderName
      ? `✓ Uploaded folder "${folderName}" (${plural(successCount, 'file')})`
      : `✓ Uploaded ${plural(successCount, 'file')}`;
  } else if (successCount === 0) {
    status = `✗ ${folder}${failCount} failed`;
  } else {
    status = `✓ ${folder}${successCount} uploaded, ✗ ${failCount} failed`;
  }

  if (failCount === 0 || !firstFailure) return { status, error: null };
  const lead =
    failCount === 1 ? "Couldn't upload " : `Couldn't upload ${plural(failCount, 'file')}. `;
  return { status, error: `${lead}${firstFailure.filename}: ${firstFailure.message}` };
}
