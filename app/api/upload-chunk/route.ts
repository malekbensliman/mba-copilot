import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { backendBase, backendHeaders } from '@/lib/backend';
import { BLOB_UPLOAD_ERROR_MESSAGE, blobPathnameFromUrl, PART_LINK_TTL_MS } from '@/lib/blob';
import { isIdList } from '@/lib/uploads';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Chunked upload endpoint for large files.
 *
 * Vercel serverless functions have a ~4.5MB request body limit.
 * Each chunk is uploaded as an individual small blob via put() (no minimum
 * size requirement), avoiding the 5MB-per-part minimum of S3 multipart.
 *
 * Client flow:
 * 1. POST ?action=part      FormData(chunk, partNumber)          → { url, partNumber }
 * 2. POST ?action=extract    { parts, filename, replace_ids? }    → parsed chunks
 *
 * `replace_ids` lists the documents the upload replaces (the browser's documents at the
 * same path); the backend deletes exactly those once the file is read.
 *
 * The extract step hands the Python backend short-lived signed links to the parts,
 * which it downloads, concatenates, and parses into chunks (no embedding) — no
 * intermediate combined blob, and no Blob credential in Python. The browser then
 * embeds those chunks in batches via /api/backend/embed-batch, keeping each
 * request under the serverless limit.
 */
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const action = request.nextUrl.searchParams.get('action');

  try {
    switch (action) {
      case 'part':
        return await handlePart(request);
      case 'extract':
        return await handleExtract(request);
      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (error) {
    console.error(`[upload-chunk] Error (action=${action}):`, error);
    const message = error instanceof Error ? error.message : 'Chunk upload failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function handlePart(request: NextRequest) {
  const formData = await request.formData();
  const chunk = formData.get('chunk') as Blob | null;
  const partNumber = parseInt(formData.get('partNumber') as string, 10);

  if (!chunk || isNaN(partNumber)) {
    return NextResponse.json({ error: 'Missing chunk or partNumber' }, { status: 400 });
  }

  const { put } = await import('@vercel/blob');
  // Private store: parts are never publicly fetchable. The extract step signs
  // short-lived read links for the backend, and the parts are deleted right after.
  let blob;
  try {
    blob = await put(`chunk-part-${partNumber}-${Date.now()}`, chunk, {
      access: 'private',
      addRandomSuffix: true,
    });
  } catch (err) {
    // Usually a Public store (private puts fail) or no store connected to the project.
    console.error(`[upload-chunk] Storing part ${partNumber} in Vercel Blob failed:`, err);
    return NextResponse.json({ error: BLOB_UPLOAD_ERROR_MESSAGE }, { status: 500 });
  }

  console.log(`[upload-chunk] Uploaded part ${partNumber} (${(chunk.size / 1024 / 1024).toFixed(2)} MB) → ${blob.url}`);

  return NextResponse.json({ url: blob.url, partNumber });
}

async function handleExtract(request: NextRequest) {
  const { parts, filename, replace_ids } = await request.json() as {
    parts: Array<{ url: string; partNumber: number }>;
    filename: string;
    replace_ids?: unknown;
  };

  if (!parts?.length || !filename) {
    return NextResponse.json({ error: 'Missing parts or filename' }, { status: 400 });
  }
  if (replace_ids !== undefined && !isIdList(replace_ids)) {
    return NextResponse.json({ error: 'Invalid replace_ids' }, { status: 400 });
  }

  // Sort parts by partNumber, extract URLs in order
  const sortedUrls = parts
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((p) => p.url);

  // The part list comes from the browser: refuse anything that isn't a Vercel Blob
  // URL before signing a single link.
  let pathnames: string[];
  try {
    pathnames = sortedUrls.map(blobPathnameFromUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid upload part URL' }, { status: 400 });
  }

  const backendUrl = backendBase(request);

  try {
    // Give Python short-lived signed GET links instead of a Blob credential. One
    // read-only token covers the parts, but each link is signed for exactly one
    // pathname and the signing secret never leaves this function. Never log them.
    const { issueSignedToken, presignUrl } = await import('@vercel/blob');
    const token = await issueSignedToken({
      pathname: '*',
      operations: ['get'],
      validUntil: Date.now() + PART_LINK_TTL_MS,
    });
    const urls = await Promise.all(
      pathnames.map(async (pathname) => {
        const { presignedUrl } = await presignUrl(token, {
          operation: 'get',
          pathname,
          access: 'private',
        });
        return presignedUrl;
      })
    );

    console.log(`[upload-chunk] Sending ${urls.length} signed part links to backend for ${filename}`);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 240000);

    const response = await fetch(`${backendUrl}/backend/extract-from-urls`, {
      method: 'POST',
      headers: backendHeaders(),
      body: JSON.stringify({ urls, filename, replace_ids }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId));

    if (!response.ok) {
      const errorText = await response.text();
      // A 400 carries a message written for the student (say, a file with no text):
      // pass it on as it is rather than wrapped in the backend's raw reply.
      if (response.status === 400) {
        const detail = (() => {
          try {
            return JSON.parse(errorText).detail;
          } catch {
            return undefined;
          }
        })();
        if (typeof detail === 'string') {
          return NextResponse.json({ error: detail }, { status: 400 });
        }
      }
      throw new Error(`Backend extraction failed: ${response.status} - ${errorText}`);
    }

    const result = await response.json();
    console.log(`[upload-chunk] Extracted ${result.total_chunks ?? '?'} chunks for ${filename}`);
    return NextResponse.json(result);
  } finally {
    // Clean up all part blobs (fire-and-forget)
    try {
      const { del } = await import('@vercel/blob');
      await Promise.all(
        sortedUrls.map((url) =>
          del(url).catch((err) =>
            console.error(`[upload-chunk] Failed to delete part blob ${url}:`, err)
          )
        )
      );
      console.log(`[upload-chunk] Cleaned up ${sortedUrls.length} part blobs`);
    } catch {
      console.warn('[upload-chunk] Failed to clean up some part blobs');
    }
  }
}
