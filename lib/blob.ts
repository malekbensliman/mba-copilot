/**
 * Helpers for the private Vercel Blob upload parts (see app/api/upload-chunk/route.ts).
 * Free of Next.js imports so `node --test` runs them directly.
 */

/** How long a signed link to an upload part stays valid: long enough for one extract. */
export const PART_LINK_TTL_MS = 10 * 60 * 1000;

const BLOB_HOST_SUFFIX = '.blob.vercel-storage.com';

/**
 * Pathname of a Vercel Blob URL, decoded and without its leading `/` (the form
 * `presignUrl` expects). Throws for anything but an https Vercel Blob URL, so a
 * tampered part list can't make the server sign links to other places.
 */
export function blobPathnameFromUrl(url: string): string {
  const notBlob = new Error('Not a Vercel Blob URL');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw notBlob;
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith(BLOB_HOST_SUFFIX)) {
    throw notBlob;
  }
  try {
    return decodeURIComponent(parsed.pathname.slice(1));
  } catch {
    throw notBlob;
  }
}

/**
 * Student-facing message when a part can't be stored: usually a Public store, or none
 * connected. It leaves out the SDK's own error text, which the server logs: that text
 * tells people to set BLOB_READ_WRITE_TOKEN, and students should connect the store instead.
 */
export const BLOB_UPLOAD_ERROR_MESSAGE =
  'Could not store this part of the upload. Make sure your Vercel Blob store is Private and ' +
  "connected to this project, then redeploy. If it already is, the exact error is in your " +
  "Vercel project's Logs.";
