"""Tests for the two-phase (extract + embed-batch) ingestion flow."""

from __future__ import annotations

import asyncio
import hashlib
import json
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from serverless.backend import index as backend

if TYPE_CHECKING:
    from collections.abc import Callable, Sequence

# The path every test uploads to.
PATH = "Week 1/report.pdf"

EXTRACT_KEYS = {"document_id", "filename", "uploaded_at", "total_chunks", "chunks", "unread"}


def _at(path: str, *ids: str) -> list[dict[str, Any]]:
    """Listed documents with these IDs, all stored at ``path``."""
    return [{"id": document_id, "filename": path} for document_id in ids]


@pytest.fixture
def ingest(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """Parse every upload into two chunks; record parses, listings and deletions, in order.

    The listing shows ``documents``: by default d1 and d2, both still at PATH.
    """
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    record = SimpleNamespace(
        parsed=0, listed=0, deleted=[], events=[], documents=_at(PATH, "d1", "d2")
    )

    def parse(_file: Any) -> list[dict[str, Any]]:
        """Stand-in for extract_structured_chunks: two chunks, whatever the file."""
        record.parsed += 1
        record.events.append("parse")
        return [{"text": "a", "chunk_index": 0}, {"text": "b", "chunk_index": 1}]

    def list_documents() -> list[dict[str, Any]]:
        """Stand-in listing of the documents as they are now."""
        record.listed += 1
        record.events.append("list")
        return list(record.documents)

    def delete_document(document_id: str) -> None:
        """Stand-in deletion that records which document went."""
        record.deleted.append(document_id)
        record.events.append(f"delete {document_id}")

    monkeypatch.setattr(backend, "extract_structured_chunks", parse)
    monkeypatch.setattr(backend, "list_documents", list_documents)
    monkeypatch.setattr(backend, "delete_document", delete_document)
    return record


def _warned_about(caplog: pytest.LogCaptureFixture, document_id: str) -> bool:
    """Whether a warning naming this document was logged."""
    return any(
        record.levelname == "WARNING" and document_id in record.getMessage()
        for record in caplog.records
    )


def test_extract_never_deletes_a_document_because_of_its_path(ingest: SimpleNamespace) -> None:
    """With nothing to replace, an upload deletes nothing, even documents listed at its path."""
    result = asyncio.run(backend._extract_and_dedupe(object(), PATH))

    assert ingest.deleted == []
    assert ingest.listed == 0
    assert set(result) == EXTRACT_KEYS
    assert result["filename"] == PATH
    assert result["total_chunks"] == 2
    assert result["document_id"].startswith("doc_")
    assert [c["chunk_index"] for c in result["chunks"]] == [0, 1]


def test_extract_deletes_exactly_the_documents_it_replaces(ingest: SimpleNamespace) -> None:
    """Only the documents the browser names are deleted: d2 is at the path too, and stays."""
    asyncio.run(backend._extract_and_dedupe(object(), PATH, replace_ids=["d1"]))

    assert ingest.deleted == ["d1"]


@pytest.mark.parametrize(
    ("stored", "upload"),
    [
        (PATH, PATH),
        (" Week 1 /  report.pdf ", PATH),  # saved before paths were cleaned
        ("Week 1/a\\b.pdf", "Week 1/a-b.pdf"),  # the browser reads a backslash as "-"
        (PATH, " Week 1/ report.pdf"),
    ],
)
def test_a_document_still_at_the_path_is_deleted(
    ingest: SimpleNamespace, stored: str, upload: str
) -> None:
    """One listing, after the slow parse and just before deleting, finds it still there."""
    ingest.documents = _at(stored, "d1")

    asyncio.run(backend._extract_and_dedupe(object(), upload, replace_ids=["d1"]))

    assert ingest.deleted == ["d1"]
    assert ingest.events == ["parse", "list", "delete d1"]


def test_a_document_moved_away_during_the_upload_is_kept(
    ingest: SimpleNamespace, caplog: pytest.LogCaptureFixture
) -> None:
    """A document moved elsewhere while the file parsed is kept, and that is logged."""
    ingest.documents = _at("Week 2/report.pdf", "d1") + _at(PATH, "d2")

    asyncio.run(backend._extract_and_dedupe(object(), PATH, replace_ids=["d1", "d2"]))

    assert ingest.deleted == ["d2"]
    assert ingest.listed == 1
    assert _warned_about(caplog, "d1")


def test_a_missing_id_is_ignored(ingest: SimpleNamespace, caplog: pytest.LogCaptureFixture) -> None:
    """An ID that no longer exists (deleted meanwhile, or never there) is skipped and logged."""
    asyncio.run(backend._extract_and_dedupe(object(), PATH, replace_ids=["gone", "d1"]))

    assert ingest.deleted == ["d1"]
    assert _warned_about(caplog, "gone")


def _unreadable(_file: Any) -> list[dict[str, Any]]:
    """Stand-in parser for a file that can't be read."""
    raise ValueError("unreadable")


def _empty(_file: Any) -> list[dict[str, Any]]:
    """Stand-in parser for a file with no text in it."""
    return []


@pytest.mark.parametrize(("parse", "error"), [(_unreadable, ValueError), (_empty, HTTPException)])
def test_a_file_without_text_replaces_nothing(
    ingest: SimpleNamespace,
    monkeypatch: pytest.MonkeyPatch,
    parse: Callable[[Any], list[dict[str, Any]]],
    error: type[Exception],
) -> None:
    """Replaced documents are deleted only once the new file has parsed into text."""
    monkeypatch.setattr(backend, "extract_structured_chunks", parse)

    with pytest.raises(error):
        asyncio.run(backend._extract_and_dedupe(object(), PATH, replace_ids=["d1"]))

    assert ingest.deleted == []
    assert ingest.listed == 0


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """A client for the backend that passes its internal-auth gate, as the Next proxy does."""
    monkeypatch.setenv("AUTH_SECRET", "test-secret")
    token = hashlib.sha256(b"test-secret").hexdigest()
    return TestClient(backend.app, headers={"x-internal-auth": token})


def _upload(client: TestClient, **fields: str) -> Any:
    """POST a small file to /extract as multipart, as the browser does, with these fields.

    Returns the client's response: an httpx2 one when httpx2 is installed.
    """
    return client.post(
        "/extract",
        files={"file": ("report.pdf", b"%PDF-1.7", "application/pdf")},
        data={"filename": PATH, **fields},
    )


def test_extract_form_names_the_documents_it_replaces(
    client: TestClient, ingest: SimpleNamespace
) -> None:
    """The multipart field replace_ids, a JSON array of IDs, says which documents go."""
    response = _upload(client, replace_ids=json.dumps(["d1", "d2"]))

    assert response.status_code == 200
    assert ingest.deleted == ["d1", "d2"]
    assert set(response.json()) == EXTRACT_KEYS
    assert response.json()["filename"] == PATH


@pytest.mark.parametrize(
    "fields", [{}, {"replace_ids": ""}, {"replace_ids": "[]"}, {"replace_ids": "null"}]
)
def test_extract_form_without_ids_deletes_nothing(
    client: TestClient, ingest: SimpleNamespace, fields: dict[str, str]
) -> None:
    """A missing or empty replace_ids replaces nothing, whatever is listed at the path."""
    response = _upload(client, **fields)

    assert response.status_code == 200
    assert ingest.deleted == []
    assert ingest.listed == 0


def test_extract_form_accepts_50_ids(client: TestClient, ingest: SimpleNamespace) -> None:
    """Fifty IDs is the most one upload can replace."""
    ids = [f"d{i}" for i in range(50)]
    ingest.documents = _at(PATH, *ids)

    response = _upload(client, replace_ids=json.dumps(ids))

    assert response.status_code == 200
    assert ingest.deleted == ids


@pytest.mark.parametrize(
    "value",
    [
        '"d1"',  # a string, not a list
        '{"ids": ["d1"]}',  # an object
        "[1]",  # not strings
        '["d1", null]',
        '["d1", ""]',  # an empty ID
        '["  "]',
        json.dumps([f"d{i}" for i in range(51)]),  # too many
        "d1",  # not JSON
        '["d1"',
    ],
)
def test_extract_form_rejects_malformed_ids_before_parsing(
    client: TestClient, ingest: SimpleNamespace, value: str
) -> None:
    """A malformed replace_ids is a 400, before the file is parsed or anything deleted."""
    response = _upload(client, replace_ids=value)

    assert response.status_code == 400
    assert response.json() == {"detail": "Invalid replace_ids."}
    assert ingest.parsed == 0
    assert ingest.deleted == []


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


def _fake_blob_downloads(
    monkeypatch, status: int = 200, extracted: list[dict[str, Any]] | None = None
) -> list[dict[str, Any]]:
    """Patch httpx.AsyncClient and parsing; return the list every GET is recorded in.

    Each parse is recorded in ``extracted``, when given, with the IDs it replaces.
    """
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

    async def fake_extract(
        file_obj: Any, filename: str, *, replace_ids: Sequence[str] = ()
    ) -> dict[str, Any]:
        """Skip real parsing; record the call and return a minimal extract result."""
        if extracted is not None:
            extracted.append({"filename": filename, "replace_ids": list(replace_ids)})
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


def test_extract_from_urls_passes_on_the_ids_it_replaces(monkeypatch) -> None:
    """The JSON field replace_ids names the documents to delete; without it, none are."""
    extracted: list[dict[str, Any]] = []
    _fake_blob_downloads(monkeypatch, extracted=extracted)

    for extra in ({"replace_ids": ["d1", "d2"]}, {}, {"replace_ids": []}, {"replace_ids": None}):
        asyncio.run(backend.extract_from_urls({"urls": [SIGNED], "filename": "f.pdf", **extra}))

    assert [e["replace_ids"] for e in extracted] == [["d1", "d2"], [], [], []]


@pytest.mark.parametrize(
    "value",
    [
        "d1",
        '["d1"]',  # JSON text: this body is JSON already
        {"ids": ["d1"]},
        [1],
        ["d1", None],
        ["d1", ""],
        ["  "],
        [f"d{i}" for i in range(51)],
    ],
)
def test_extract_from_urls_rejects_malformed_ids_before_downloading(monkeypatch, value) -> None:
    """A malformed replace_ids is a 400, checked before any part is fetched."""
    calls = _fake_blob_downloads(monkeypatch)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            backend.extract_from_urls({"urls": [SIGNED], "filename": "f.pdf", "replace_ids": value})
        )

    assert exc.value.status_code == 400
    assert exc.value.detail == "Invalid replace_ids."
    assert calls == []
