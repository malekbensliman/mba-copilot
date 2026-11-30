"""Tests for moving documents between folders, and for chat with no documents selected."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any
from unittest import mock

import pytest
from fastapi import HTTPException

from serverless.backend import index as backend


class FakeUpdateIndex:
    """Stand-in for a Pinecone index that records metadata updates by filter."""

    def __init__(self, matched: dict[str, int]) -> None:
        """Map each document ID to how many records an update for it matches."""
        self.matched = matched
        self.update_calls: list[dict[str, Any]] = []

    def update(self, **kwargs: Any) -> SimpleNamespace:
        """Record the call and report the configured match count, like the client."""
        self.update_calls.append(kwargs)
        document_id = kwargs["filter"]["document_id"]["$eq"]
        return SimpleNamespace(matched_records=self.matched.get(document_id, 0))


def _moves(*pairs: tuple[str, str]) -> Any:
    """Build a MoveRequest from (document_id, filename) pairs."""
    return backend.MoveRequest(
        moves=[backend.DocumentMove(document_id=doc, filename=name) for doc, name in pairs]
    )


def test_move_document_renames_every_chunk_by_document_filter():
    """One update per document, selected by document_id, sets the new filename."""
    fake = FakeUpdateIndex({"doc_1": 12})

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        matched = backend.move_document("doc_1", "Week 1/Case.pdf")

    assert matched == 12
    assert fake.update_calls == [
        {
            "filter": {"document_id": {"$eq": "doc_1"}},
            "set_metadata": {"filename": "Week 1/Case.pdf"},
        }
    ]


def test_move_documents_reports_moved_and_not_found():
    """A document whose update matches nothing is reported as not found."""
    fake = FakeUpdateIndex({"doc_1": 3})

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        result = asyncio.run(
            backend.move_documents(_moves(("doc_1", "A/x.pdf"), ("doc_gone", "A/y.pdf")))
        )

    assert result == {"moved": ["doc_1"], "not_found": ["doc_gone"]}


@pytest.mark.parametrize(
    "bad",
    ["", "  ", "a//b.pdf", "../a.pdf", "a/./b.pdf", "a\\b.pdf", "/a.pdf", "a/", "x" * 513],
)
def test_move_documents_rejects_bad_paths_before_writing(bad):
    """Every path is checked before anything is written, even ones a browser can't send."""
    fake = FakeUpdateIndex({"doc_1": 3, "doc_2": 3})

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(backend.move_documents(_moves(("doc_1", "Fine/ok.pdf"), ("doc_2", bad))))

    assert exc.value.status_code == 400
    assert fake.update_calls == []


def test_move_documents_failure_returns_clean_error():
    """A Pinecone failure becomes a clean 500, never the internal error text."""

    class BrokenIndex:
        def update(self, **kwargs: Any) -> None:
            raise RuntimeError("internals")

    with mock.patch.object(backend, "get_pinecone_index", return_value=BrokenIndex()):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(backend.move_documents(_moves(("doc_1", "A/x.pdf"))))

    assert exc.value.status_code == 500
    assert exc.value.detail == "Failed to move documents."


def test_chat_with_no_documents_selected_skips_retrieval():
    """An empty selection searches nothing: no embedding, no Pinecone query, no sources."""

    def must_not_run(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("retrieval ran although no documents are selected")

    with (
        mock.patch.object(backend, "generate_embedding", must_not_run),
        mock.patch.object(backend, "query_similar", must_not_run),
        mock.patch.object(backend, "generate_answer", return_value="answer"),
    ):
        response = asyncio.run(backend.chat(backend.ChatRequest(message="hi", document_ids=[])))

    assert response.answer == "answer"
    assert response.sources == []
