"""Tests for moving documents between folders, and for chat with no documents selected."""

from __future__ import annotations

import asyncio
import threading
import time
from itertools import pairwise
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any
from unittest import mock

import pytest
from fastapi import HTTPException

from serverless.backend import index as backend

if TYPE_CHECKING:
    from collections.abc import Collection


class FakeUpdateIndex:
    """Stand-in for a Pinecone index that records metadata updates by filter."""

    def __init__(
        self,
        matched: dict[str, int],
        *,
        failing: Collection[str] = (),
        delays: dict[str, float] | None = None,
    ) -> None:
        """Map each document ID to how many records an update for it matches.

        An update for a ``failing`` ID raises; ``delays`` makes some updates take a while.
        """
        self.matched = matched
        self.failing = set(failing)
        self.delays = delays or {}
        self.update_calls: list[dict[str, Any]] = []

    def update(self, **kwargs: Any) -> SimpleNamespace:
        """Record the call and report the configured match count, like the client."""
        self.update_calls.append(kwargs)
        document_id = kwargs["filter"]["document_id"]["$eq"]
        time.sleep(self.delays.get(document_id, 0.0))
        if document_id in self.failing:
            raise RuntimeError(f"internals of {document_id}")
        return SimpleNamespace(matched_records=self.matched.get(document_id, 0))


class OverlapProbe:
    """Stand-in index whose updates take a moment, recording how many overlap, and where."""

    def __init__(self) -> None:
        """Start with no updates seen."""
        self._lock = threading.Lock()
        self.active = 0
        self.peak = 0
        self.threads: set[int] = set()

    def update(self, **kwargs: Any) -> SimpleNamespace:
        """Count this update as running for a moment, then report one matched record."""
        with self._lock:
            self.active += 1
            self.peak = max(self.peak, self.active)
            self.threads.add(threading.get_ident())
        time.sleep(0.1)
        with self._lock:
            self.active -= 1
        return SimpleNamespace(matched_records=1)


def _moves(*pairs: tuple[str, str]) -> Any:
    """Build a MoveRequest from (document_id, filename) pairs."""
    return backend.MoveRequest(
        moves=[backend.DocumentMove(document_id=doc, filename=name) for doc, name in pairs]
    )


@pytest.fixture(autouse=True)
def planned_starts(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """When each paced move was due to start: asyncio.sleep notes it instead of waiting.

    So no test here really waits for a move's turn.
    """
    starts: list[float] = []

    async def note_start(delay: float, result: Any = None) -> Any:
        """Stand-in for asyncio.sleep: note when the wait would end, and don't wait."""
        starts.append(time.monotonic() + delay)
        return result

    monkeypatch.setattr(asyncio, "sleep", note_start)
    return starts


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

    assert result == {"moved": ["doc_1"], "not_found": ["doc_gone"], "failed": []}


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


def test_a_failed_move_is_reported_without_stopping_the_others(caplog):
    """Each document moves on its own: one whose update raises is listed as failed.

    The earlier documents finish last, yet every list keeps the order of the request, and
    the error is logged, never sent.
    """
    fake = FakeUpdateIndex(
        {"doc_1": 3, "doc_2": 5, "doc_4": 2},
        failing={"doc_bad", "doc_worse"},
        delays={"doc_1": 0.15, "doc_bad": 0.12, "doc_gone": 0.09, "doc_2": 0.06},
    )
    order = ["doc_1", "doc_bad", "doc_gone", "doc_2", "doc_worse", "doc_4", "doc_gone_too"]

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        result = asyncio.run(
            backend.move_documents(_moves(*((doc, f"New/{doc}.pdf") for doc in order)))
        )

    assert result == {
        "moved": ["doc_1", "doc_2", "doc_4"],
        "not_found": ["doc_gone", "doc_gone_too"],
        "failed": ["doc_bad", "doc_worse"],
    }
    assert len(fake.update_calls) == len(order)
    assert "internals" not in str(result)
    logged = {str(r.exc_info[1]) for r in caplog.records if r.levelname == "ERROR" and r.exc_info}
    assert logged == {"internals of doc_bad", "internals of doc_worse"}


def _numbered_moves(count: int) -> Any:
    """A MoveRequest moving doc_0 … doc_<count - 1> into folder A."""
    return _moves(*((f"doc_{i}", f"A/{i}.pdf") for i in range(count)))


def test_moves_run_in_worker_threads_off_the_event_loop():
    """Pinecone's client blocks, so moves run in worker threads, several at once."""
    probe = OverlapProbe()

    with mock.patch.object(backend, "get_pinecone_index", return_value=probe):
        result = asyncio.run(backend.move_documents(_numbered_moves(6)))

    assert result["moved"] == [f"doc_{i}" for i in range(6)]
    # asyncio.run drives the event loop in this thread.
    assert threading.get_ident() not in probe.threads
    assert probe.peak > 1


def test_moves_run_at_most_four_at_a_time():
    """No more than four updates run at once."""
    probe = OverlapProbe()

    with mock.patch.object(backend, "get_pinecone_index", return_value=probe):
        asyncio.run(backend.move_documents(_numbered_moves(8)))

    assert probe.peak == 4


def test_moves_start_at_most_ten_a_second(planned_starts):
    """Pinecone takes about 20 updates by metadata a second, so moves start 0.1 s apart.

    Results still come back in the order of the request.
    """
    fake = FakeUpdateIndex({f"doc_{i}": 1 for i in range(12)})

    with mock.patch.object(backend, "get_pinecone_index", return_value=fake):
        result = asyncio.run(backend.move_documents(_numbered_moves(12)))

    assert len(planned_starts) == 12
    gaps = [later - earlier for earlier, later in pairwise(planned_starts)]
    assert gaps == pytest.approx([0.1] * 11, abs=0.02)
    assert result["moved"] == [f"doc_{i}" for i in range(12)]


def test_start_pacer_spaces_out_starts():
    """Starts asked for at once are spread out; one after a quiet spell goes straight away."""
    clock = SimpleNamespace(now=0.0)
    pacer = backend.StartPacer(0.1, clock=lambda: clock.now)

    waits = [pacer.reserve() for _ in range(4)]  # four at once start at 0, 0.1, 0.2, 0.3
    clock.now = 0.25  # the next goes 0.1 s after the fourth
    waits.append(pacer.reserve())
    clock.now = 10.0  # long after the last start
    waits += [pacer.reserve(), pacer.reserve()]

    assert waits == pytest.approx([0.0, 0.1, 0.2, 0.3, 0.15, 0.0, 0.1])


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
