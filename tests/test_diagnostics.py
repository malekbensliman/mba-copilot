"""Tests for the /diagnostics endpoint configuration checks."""

from __future__ import annotations

import asyncio
from unittest import mock

from serverless.backend import index as backend


def test_diagnostics_flags_missing_keys(monkeypatch):
    """Missing API keys are reported and the overall status is not ok."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", None)
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", None)

    result = asyncio.run(backend.diagnostics())

    assert result["ok"] is False
    assert any(not check["ok"] for check in result["checks"])


def test_diagnostics_ok_when_index_dimension_matches(monkeypatch):
    """Keys, an OIDC-connected Blob store (BLOB_STORE_ID only) and a matching index: ok."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    monkeypatch.setenv("BLOB_STORE_ID", "store_abc")
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    fake_pc = mock.MagicMock()
    fake_pc.indexes.describe.return_value.dimension = backend.config.EMBEDDING_DIMENSIONS

    with mock.patch("pinecone.Pinecone", return_value=fake_pc):
        result = asyncio.run(backend.diagnostics())

    assert result["ok"] is True


def test_diagnostics_blob_ok_with_read_write_token_only(monkeypatch):
    """A store connected with a read-write token (e.g. created from the CLI) also counts."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test")
    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    fake_pc = mock.MagicMock()
    fake_pc.indexes.describe.return_value.dimension = backend.config.EMBEDDING_DIMENSIONS

    with mock.patch("pinecone.Pinecone", return_value=fake_pc):
        result = asyncio.run(backend.diagnostics())

    blob_check = next(c for c in result["checks"] if "blob" in c["name"].lower())
    assert blob_check["ok"] is True


def test_diagnostics_flags_missing_blob_storage(monkeypatch):
    """No connected store is reported, telling the student to connect a Private store."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    monkeypatch.delenv("BLOB_STORE_ID", raising=False)
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)
    fake_pc = mock.MagicMock()
    fake_pc.indexes.describe.return_value.dimension = backend.config.EMBEDDING_DIMENSIONS

    with mock.patch("pinecone.Pinecone", return_value=fake_pc):
        result = asyncio.run(backend.diagnostics())

    assert result["ok"] is False
    blob_check = next(c for c in result["checks"] if "blob" in c["name"].lower())
    assert blob_check["ok"] is False
    assert "Private" in blob_check["detail"]
    assert blob_check["detail"] == (
        "No Blob store is connected. In Vercel → Storage, create a Private Blob store, "
        "connect it to this project, then redeploy (required for files larger than 4 MB)."
    )


def test_diagnostics_flags_wrong_dimension(monkeypatch):
    """A Pinecone index with the wrong dimension is reported clearly."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    fake_pc = mock.MagicMock()
    fake_pc.indexes.describe.return_value.dimension = 1536

    with mock.patch("pinecone.Pinecone", return_value=fake_pc):
        result = asyncio.run(backend.diagnostics())

    assert result["ok"] is False
    index_check = next(c for c in result["checks"] if "index" in c["name"].lower())
    assert index_check["ok"] is False
    assert "1536" in index_check["detail"]


def test_diagnostics_flags_index_without_a_vector_dimension(monkeypatch):
    """An index with no single dense dimension (e.g. sparse-only) is a clear failure.

    pinecone 10's ``IndexModel.dimension`` is ``None`` for such schemas; that must not
    surface as the misleading "Could not reach the index" message.
    """
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    fake_pc = mock.MagicMock()
    fake_pc.indexes.describe.return_value.dimension = None

    with mock.patch("pinecone.Pinecone", return_value=fake_pc):
        result = asyncio.run(backend.diagnostics())

    index_check = next(c for c in result["checks"] if "index" in c["name"].lower())
    assert index_check["ok"] is False
    assert "Could not reach" not in index_check["detail"]
    assert "1024" in index_check["detail"]
