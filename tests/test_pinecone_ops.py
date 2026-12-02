"""Unit tests for Pinecone operations.

These tests mock the Pinecone index entirely so they never reach the real
Pinecone or OpenAI services (no API keys are required to run them).
"""

from __future__ import annotations

from collections.abc import Sequence
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any
from unittest import mock

from pinecone.models.vectors.responses import ListItem, ListResponse

from serverless.backend import index as backend

if TYPE_CHECKING:
    from collections.abc import Iterator

# Aliases for annotations inside ``FakeIndex``: its ``list`` method shadows the
# builtin in the class body, so ``list[str]`` there would subscript the method.
# Sequence (read-only, covariant) so tests can pass plain ``list[str]`` pages.
IdPage = Sequence[str | None]
IdPages = Sequence[IdPage]


class FakeIndex:
    """Minimal stand-in for a Pinecone ``Index`` used by ``delete_document``.

    ``list`` mimics the real client (pinecone 10): a generator yielding one
    ``ListResponse`` page at a time, whose items are ``ListItem`` objects carrying
    an ``id`` (not bare strings). ``delete`` records every call so tests can
    assert on the IDs that were requested for deletion.
    """

    def __init__(self, pages: IdPages) -> None:
        """Store the pages of IDs that ``list`` will yield."""
        self._pages = pages
        self.list_calls: list[dict[str, Any]] = []
        self.delete_calls: list[dict[str, Any]] = []

    def list(self, **kwargs: Any) -> Iterator[ListResponse]:
        """Yield each configured page as a real ``ListResponse``, recording the kwargs."""
        self.list_calls.append(kwargs)
        for page in self._pages:
            yield ListResponse(vectors=[ListItem(id=vector_id) for vector_id in page])

    def delete(self, **kwargs: Any) -> dict[str, Any]:
        """Record a delete call and return an empty response like the client."""
        self.delete_calls.append(kwargs)
        return {}


def test_delete_document_lists_with_correct_prefix() -> None:
    """``delete_document`` lists IDs using the ``f"{document_id}_"`` prefix."""
    document_id = "doc_123_abcdef"
    fake = FakeIndex(pages=[[f"{document_id}_chunk_0", f"{document_id}_chunk_1"]])

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.delete_document(document_id)

    assert len(fake.list_calls) == 1
    assert fake.list_calls[0].get("prefix") == f"{document_id}_"


def test_delete_document_deletes_collected_ids() -> None:
    """``delete_document`` deletes exactly the IDs returned by ``list``."""
    document_id = "doc_123_abcdef"
    expected_ids = [
        f"{document_id}_chunk_0",
        f"{document_id}_chunk_1",
        f"{document_id}_chunk_2",
    ]
    fake = FakeIndex(pages=[expected_ids])

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.delete_document(document_id)

    assert len(fake.delete_calls) == 1
    assert fake.delete_calls[0].get("ids") == expected_ids


def test_delete_document_collects_ids_across_pages() -> None:
    """IDs spread across multiple pages are all collected before deletion."""
    document_id = "doc_xyz_000000"
    page_one = [f"{document_id}_chunk_0", f"{document_id}_chunk_1"]
    page_two = [f"{document_id}_chunk_2"]
    fake = FakeIndex(pages=[page_one, page_two])

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.delete_document(document_id)

    assert len(fake.delete_calls) == 1
    assert fake.delete_calls[0].get("ids") == page_one + page_two


def test_delete_document_no_ids_skips_delete() -> None:
    """When no IDs match the prefix, ``delete`` is never called."""
    fake = FakeIndex(pages=[])

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.delete_document("doc_missing_999999")

    assert fake.delete_calls == []


def test_delete_document_never_deletes_another_documents_chunks() -> None:
    """An ID that starts another document's ID deletes none of that document's chunks.

    Listing by ``f"{document_id}_"`` alone lets ``"doc"`` match every document (they
    are all ``doc_…``) and a bare timestamp match every document uploaded that second.
    """
    others = ["doc_123_abcdef_chunk_0", "doc_123_abcdef_chunk_1", "doc_123_zzzzzz_chunk_0"]
    for short_id in ("doc", "doc_123"):
        fake = FakeIndex(pages=[others])

        with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
            backend.delete_document(short_id)

        assert fake.delete_calls == [], short_id


def test_delete_document_batches_large_id_sets() -> None:
    """More than 1000 IDs are deleted in batches of at most 1000."""
    document_id = "doc_big_111111"
    all_ids = [f"{document_id}_chunk_{i}" for i in range(2500)]
    fake = FakeIndex(pages=[all_ids])

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.delete_document(document_id)

    # 2500 IDs -> batches of 1000, 1000, 500.
    assert len(fake.delete_calls) == 3
    batched_ids = [call["ids"] for call in fake.delete_calls]
    assert [len(b) for b in batched_ids] == [1000, 1000, 500]
    # The concatenation of all batches must equal the full set, in order.
    flattened = [vid for batch in batched_ids for vid in batch]
    assert flattened == all_ids


def test_delete_document_skips_items_without_an_id() -> None:
    """``ListItem.id`` is optional in the SDK; items without one are never deleted."""
    document_id = "doc_opt_222222"
    fake = FakeIndex(pages=[[None, f"{document_id}_chunk_0"]])

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.delete_document(document_id)

    assert fake.delete_calls[0].get("ids") == [f"{document_id}_chunk_0"]


class FakeQueryIndex:
    """Stand-in for a Pinecone index that records every query and finds nothing."""

    def __init__(self) -> None:
        """Start with no queries recorded."""
        self.query_calls: list[dict[str, Any]] = []

    def query(self, **kwargs: Any) -> SimpleNamespace:
        """Record the query and return no matches, shaped like the client's response."""
        self.query_calls.append(kwargs)
        return SimpleNamespace(matches=[])


def test_query_similar_with_an_empty_selection_searches_nothing() -> None:
    """An empty list of documents searches none of them: Pinecone isn't even asked."""
    fake = FakeQueryIndex()

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake) as get_index:
        assert backend.query_similar([0.0], document_ids=[]) == []

    assert fake.query_calls == []
    get_index.assert_not_called()


def test_query_similar_without_a_selection_searches_everything() -> None:
    """``None`` searches every document, unfiltered; a list searches only those documents."""
    fake = FakeQueryIndex()

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        backend.query_similar([0.0])
        backend.query_similar([0.0], document_ids=["doc_1", "doc_2"])

    assert [call["filter"] for call in fake.query_calls] == [
        None,
        {"document_id": {"$in": ["doc_1", "doc_2"]}},
    ]
