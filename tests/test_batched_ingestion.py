"""Tests for the two-phase (extract + embed-batch) ingestion flow."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx
import pytest
from fastapi import HTTPException

from serverless.backend import index as backend


def test_extract_and_dedupe_returns_chunks_and_drops_same_name(monkeypatch) -> None:
    """Phase 1 returns the parsed chunks and deletes only the same-name doc."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    monkeypatch.setattr(
        backend,
        "extract_structured_chunks",
        lambda _file: [{"text": "a", "chunk_index": 0}, {"text": "b", "chunk_index": 1}],
    )
    monkeypatch.setattr(
        backend,
        "list_documents",
        lambda: [
            {"id": "old_doc", "filename": "report.pdf"},
            {"id": "keep_doc", "filename": "other.pdf"},
        ],
    )
    deleted: list[str] = []
    monkeypatch.setattr(backend, "delete_document", lambda doc_id: deleted.append(doc_id))

    result = asyncio.run(backend._extract_and_dedupe(object(), "report.pdf"))

    assert result["filename"] == "report.pdf"
    assert result["total_chunks"] == 2
    assert result["document_id"].startswith("doc_")
    assert [c["chunk_index"] for c in result["chunks"]] == [0, 1]
    # Only the document sharing the filename is removed.
    assert deleted == ["old_doc"]


def test_embed_and_store_uses_chunk_index_for_ids(monkeypatch) -> None:
    """A later batch maps to globally-correct IDs, not its position in the batch."""
    captured: dict[str, Any] = {}

    async def fake_embed(texts: list[str]) -> list[list[float]]:
        """Return one trivial embedding per input text."""
        return [[0.0] for _ in texts]

    monkeypatch.setattr(backend, "generate_embeddings_batch", fake_embed)
    monkeypatch.setattr(backend, "store_chunks", lambda records: captured.update(records=records))

    # Second batch of a 4-chunk document: chunk_index 2 and 3.
    batch = [{"text": "c2", "chunk_index": 2}, {"text": "c3", "chunk_index": 3}]
    count = asyncio.run(
        backend._embed_and_store("doc_1", "f.pdf", "2026-01-01T00:00:00Z", 4, batch)
    )

    assert count == 2
    records = captured["records"]
    assert [r["id"] for r in records] == ["doc_1_chunk_2", "doc_1_chunk_3"]
    assert [r["metadata"]["chunk_index"] for r in records] == [2, 3]
    assert all(r["metadata"]["is_first_chunk"] is False for r in records)
    assert all(r["metadata"]["total_chunks"] == 4 for r in records)


def test_embed_and_store_marks_only_first_chunk(monkeypatch) -> None:
    """``is_first_chunk`` is true only for the chunk with index 0."""
    captured: dict[str, Any] = {}

    async def fake_embed(texts: list[str]) -> list[list[float]]:
        """Return one trivial embedding per input text."""
        return [[0.0] for _ in texts]

    monkeypatch.setattr(backend, "generate_embeddings_batch", fake_embed)
    monkeypatch.setattr(backend, "store_chunks", lambda records: captured.update(records=records))

    batch = [{"text": "c0", "chunk_index": 0}, {"text": "c1", "chunk_index": 1}]
    asyncio.run(backend._embed_and_store("doc_x", "f.pdf", "2026-01-01T00:00:00Z", 2, batch))

    records = captured["records"]
    assert records[0]["metadata"]["is_first_chunk"] is True
    assert records[1]["metadata"]["is_first_chunk"] is False


SIGNED = "https://abc.private.blob.vercel-storage.com/p1?vercel-blob-signature=x"


class _FakeResponse:
    """Stand-in for an httpx response; a 4xx/5xx status raises like httpx does."""

    def __init__(self, url: str, status: int = 200) -> None:
        """Remember the URL and the status this fake reports."""
        self.url = url
        self.status = status
        self.content = b"part-bytes"

    def raise_for_status(self) -> None:
        """Raise httpx.HTTPStatusError for error statuses, as the real response does."""
        if self.status >= 400:
            request = httpx.Request("GET", self.url)
            raise httpx.HTTPStatusError(
                f"{self.status} Forbidden",
                request=request,
                response=httpx.Response(self.status, request=request),
            )


def _fake_blob_downloads(monkeypatch, status: int = 200) -> list[dict[str, Any]]:
    """Patch httpx.AsyncClient and parsing; return the list every GET is recorded in."""
    calls: list[dict[str, Any]] = []

    class FakeClient:
        """Async-context stand-in for httpx.AsyncClient that records each GET."""

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            """Accept and ignore the real client's constructor arguments."""

        async def __aenter__(self) -> FakeClient:
            """Enter the async context, returning self."""
            return self

        async def __aexit__(self, *args: Any) -> bool:
            """Exit the async context without suppressing exceptions."""
            return False

        async def get(self, url: str, headers: dict[str, str] | None = None) -> _FakeResponse:
            """Record the URL and headers, then return a fake response."""
            calls.append({"url": url, "headers": headers})
            return _FakeResponse(url, status)

    async def fake_extract(file_obj: Any, filename: str) -> dict[str, Any]:
        """Skip real parsing; return a minimal extract result."""
        return {"document_id": "doc_1", "filename": filename, "total_chunks": 0, "chunks": []}

    monkeypatch.setattr("httpx.AsyncClient", FakeClient)
    monkeypatch.setattr(backend, "_extract_and_dedupe", fake_extract)
    return calls


def test_extract_from_urls_sends_no_auth_header(monkeypatch) -> None:
    """Parts arrive as signed links, so no Blob credential is sent, even when one is set."""
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_secret")
    calls = _fake_blob_downloads(monkeypatch)

    asyncio.run(backend.extract_from_urls({"urls": [SIGNED], "filename": "f.pdf"}))

    assert [c["url"] for c in calls] == [SIGNED]
    assert not (calls[0]["headers"] or {}).get("Authorization")


@pytest.mark.parametrize(
    "url",
    [
        "https://evil.example.com/p1",
        "http://abc.private.blob.vercel-storage.com/p1",
        "https://blob.vercel-storage.com.evil.com/p1",
    ],
)
def test_extract_from_urls_rejects_non_blob_urls(monkeypatch, url: str) -> None:
    """Any non-https or non-Vercel-Blob URL is a 400, checked before any part is fetched."""
    calls = _fake_blob_downloads(monkeypatch)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(backend.extract_from_urls({"urls": [SIGNED, url], "filename": "f.pdf"}))

    assert exc.value.status_code == 400
    assert calls == []


def test_extract_from_urls_rejected_signed_link_returns_clean_error(monkeypatch) -> None:
    """An expired or refused signed link (403) gives the generic error, never the URL."""
    _fake_blob_downloads(monkeypatch, status=403)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(backend.extract_from_urls({"urls": [SIGNED], "filename": "f.pdf"}))

    assert exc.value.status_code == 500
    assert exc.value.detail == "Failed to extract the document."
