"""Tests for the Pinecone index the copilot creates itself."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest import mock

import pytest
from pinecone.errors import ConflictError, NotFoundError, UnauthorizedError

from serverless.backend import index as backend


def _error(kind: type[Exception]) -> Exception:
    return kind.__new__(kind)


def _index(*fields: str) -> SimpleNamespace:
    return SimpleNamespace(
        dimension=backend.config.EMBEDDING_DIMENSIONS,
        schema=SimpleNamespace(fields=dict.fromkeys(fields)),
    )


@pytest.mark.parametrize("raced", [False, True])
def test_a_missing_index_is_created(raced: bool) -> None:
    """The index is created with our vectors' size; losing a race to create it is fine."""
    pc = mock.MagicMock()
    pc.indexes.describe.side_effect = [_error(NotFoundError), _index("_values")]
    if raced:
        pc.indexes.create.side_effect = _error(ConflictError)

    assert backend.ensure_pinecone_index(pc).dimension == 1024

    request = pc.indexes.create.call_args.kwargs
    assert request["name"] == backend.config.PINECONE_INDEX
    assert request["schema"]["fields"] == {
        "_values": {"type": "dense_vector", "dimension": 1024, "metric": "cosine"}
    }


def test_an_existing_index_and_other_errors_create_nothing() -> None:
    """Only "not found" leads to a new index: a refused key doesn't."""
    pc = mock.MagicMock()
    backend.ensure_pinecone_index(pc)
    pc.indexes.describe.side_effect = _error(UnauthorizedError)
    with pytest.raises(UnauthorizedError):
        backend.ensure_pinecone_index(pc)

    pc.indexes.create.assert_not_called()


@pytest.mark.parametrize(("fields", "ok"), [(("_values",), True), (("chunk_text", "title"), False)])
def test_diagnostics_names_the_wrong_kind_of_index(
    fields: tuple[str, ...], ok: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An index that makes its own embeddings also says 1024, but can't be used."""
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")
    pc = mock.MagicMock()
    pc.indexes.describe.return_value = _index(*fields)

    with mock.patch("pinecone.Pinecone", return_value=pc):
        checks = asyncio.run(backend.diagnostics())["checks"]

    check = next(c for c in checks if "index" in c["name"].lower())
    assert check["ok"] is ok
    if not ok:
        assert "new name" in check["detail"]
