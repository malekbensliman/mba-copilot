"""Live check: one chat call, then write, find and delete a throwaway vector in Pinecone.

Run it with `npm run check:live`, which loads `.env` through `uv run --env-file .env`.
It prints the OpenAI-compatible endpoint's host, the index name, and PASS or FAIL for
each check. It never prints an exception's message, because auth errors can quote part
of a key: a failure shows only the exception type and, when there is one, the HTTP status.

`--fresh-index` instead creates a temporary index (1024 dims, cosine, AWS us-east-1),
runs the write/find/delete checks against it, and deletes it. That tells us whether a
newly created index still accepts this app's vector upserts.
"""

from __future__ import annotations

import argparse
import asyncio
import time
from datetime import datetime, timezone
from typing import TYPE_CHECKING
from urllib.parse import urlparse
from uuid import uuid4

from serverless.backend import index as backend

if TYPE_CHECKING:
    from collections.abc import Callable

POLL_SECONDS = 30
PROBE_TEXT = "MBA Copilot live check sentence about pineapple logistics."


def _describe_failure(exc: BaseException) -> str:
    """Return the exception type and HTTP status, if any. Never the message."""
    status = getattr(exc, "status_code", None) or getattr(exc, "status", None)
    return type(exc).__name__ + (f" status={status}" if isinstance(status, int) else "")


def _poll(condition: Callable[[], bool], seconds: float = POLL_SECONDS) -> bool:
    """Re-check ``condition`` once a second until it holds or ``seconds`` have passed."""
    deadline = time.monotonic() + seconds
    while not condition():
        if time.monotonic() >= deadline:
            return False
        time.sleep(1)
    return True


def _check(name: str, step: Callable[[], bool]) -> bool:
    """Run one check, print PASS or FAIL, and return whether it passed."""
    try:
        ok = step()
    except Exception as exc:
        print(f"FAIL {name}: {_describe_failure(exc)}")
        return False
    print(f"PASS {name}" if ok else f"FAIL {name}: unexpected result")
    return ok


def _chat() -> bool:
    """The chat model answers a trivial prompt."""
    return bool(backend.generate_answer("Reply with the single word OK.", []).strip())


def _ingest(doc_id: str) -> bool:
    """One chunk is embedded and upserted."""
    uploaded_at = datetime.now(timezone.utc).isoformat()
    chunks = [{"text": PROBE_TEXT, "chunk_index": 0}]
    stored = asyncio.run(backend._embed_and_store(doc_id, "live-check.txt", uploaded_at, 1, chunks))
    return stored == 1


def _query(doc_id: str) -> bool:
    """A semantic query finds the chunk (indexing is eventually consistent, so poll)."""
    embedding = backend.generate_embedding("pineapple logistics")
    return _poll(
        lambda: any(
            match.get("document_id") == doc_id
            for match in backend.query_similar(embedding, top_k=5, document_ids=[doc_id])
        )
    )


def _delete(doc_id: str) -> bool:
    """The document is deleted by ID, and its chunk IDs disappear from the index."""
    backend.delete_document(doc_id)
    index = backend.get_pinecone_index()
    return _poll(
        lambda: not any(item.id for page in index.list(prefix=f"{doc_id}_") for item in page)
    )


def run_checks(index_name: str | None) -> bool:
    """Run the live checks and return whether all passed.

    Args:
        index_name: None checks chat plus Pinecone on the configured index. A name
            runs only the Pinecone checks, against that index.
    """
    if index_name is not None:
        backend.config.PINECONE_INDEX = index_name
        backend._pinecone_index = None  # drop the client cached for the configured index
    print(f"endpoint: {urlparse(backend.config.OPENAI_BASE_URL).hostname}")
    print(f"index: {backend.config.PINECONE_INDEX}")

    results = [_check("chat", _chat)] if index_name is None else []
    doc_id = f"livecheck_{uuid4().hex[:12]}"
    try:
        stored = _check("ingest", lambda: _ingest(doc_id))
        results.append(stored)
        if stored:
            results.append(_check("query", lambda: _query(doc_id)))
        else:
            print("FAIL query: skipped because ingest failed")
            results.append(False)
    finally:
        results.append(_check("delete", lambda: _delete(doc_id)))
    return all(results)


def _fresh_index_probe() -> bool:
    """Create a temporary index, run the Pinecone checks on it, then delete it."""
    from pinecone import Pinecone, ServerlessSpec

    pc = Pinecone(api_key=backend.config.PINECONE_API_KEY)
    name = f"livecheck-{uuid4().hex[:8]}"
    print(f"creating temporary index {name} (1024 dims, cosine, aws us-east-1)")
    ok = False
    try:
        pc.indexes.create(
            name=name,
            dimension=backend.config.EMBEDDING_DIMENSIONS,
            metric="cosine",
            spec=ServerlessSpec(cloud="aws", region="us-east-1"),
            timeout=300,
        )
        ok = run_checks(name)
    except Exception as exc:
        print(f"FAIL create index: {_describe_failure(exc)}")
    finally:
        try:
            if pc.indexes.exists(name):
                pc.indexes.delete(name)
                print(f"deleted temporary index {name}")
        except Exception as exc:
            print(
                f"WARNING could not delete {name} ({_describe_failure(exc)}): delete it in Pinecone"
            )
    return ok


def main() -> int:
    """Parse arguments, run the checks, and return the process exit code."""
    parser = argparse.ArgumentParser(description="Live check against the endpoint and Pinecone.")
    parser.add_argument(
        "--fresh-index",
        action="store_true",
        help="probe a temporary, newly created index instead of the configured one",
    )
    args = parser.parse_args()
    ok = _fresh_index_probe() if args.fresh_index else run_checks(None)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
