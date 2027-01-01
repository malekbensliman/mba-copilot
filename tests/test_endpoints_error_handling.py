"""Error-handling tests for the FastAPI endpoints.

These verify that when an internal operation fails, the handler returns a
generic 500 message and never leaks exception text or a traceback to the client.
"""

from __future__ import annotations

import asyncio
from io import BytesIO
from unittest import mock

import pytest
from fastapi import HTTPException, UploadFile

from serverless.backend import index as backend


def _logged_with_traceback(caplog: pytest.LogCaptureFixture, message: str) -> bool:
    """Whether an error carrying this message was logged with its traceback (logger.exception)."""
    return any(
        record.levelname == "ERROR"
        and isinstance(record.exc_info, tuple)
        and str(record.exc_info[1]) == message
        for record in caplog.records
    )


def test_chat_error_returns_clean_detail() -> None:
    """A failure during chat yields a generic 500 with no internal details."""
    request = backend.ChatRequest(message="hello")

    with mock.patch.object(
        backend, "generate_embedding", side_effect=RuntimeError("secret-internal-error")
    ):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(backend.chat(request))

    assert exc_info.value.status_code == 500
    assert exc_info.value.detail == "Failed to generate a response."
    assert "secret-internal-error" not in str(exc_info.value.detail)
    assert "Traceback" not in str(exc_info.value.detail)


def test_extract_error_returns_clean_detail() -> None:
    """A failure during extract yields a generic 500 without a traceback."""
    upload_file = UploadFile(file=BytesIO(b"some content"), filename="notes.txt")

    with mock.patch.object(
        backend, "_extract_and_dedupe", side_effect=RuntimeError("secret-internal-error")
    ):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(backend.extract(upload_file, None))

    assert exc_info.value.status_code == 500
    assert exc_info.value.detail == "Failed to extract the document."
    assert "secret-internal-error" not in str(exc_info.value.detail)
    assert "Traceback" not in str(exc_info.value.detail)


def test_list_documents_error_returns_clean_detail(caplog: pytest.LogCaptureFixture) -> None:
    """A failure listing documents is logged and yields a plain 500, never the error text."""
    with mock.patch.object(
        backend, "list_documents", side_effect=RuntimeError("secret-internal-error")
    ):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(backend.get_documents())

    assert exc_info.value.status_code == 500
    assert exc_info.value.detail == "Couldn't load your documents."
    assert _logged_with_traceback(caplog, "secret-internal-error")


def test_delete_document_error_returns_clean_detail(caplog: pytest.LogCaptureFixture) -> None:
    """A failure deleting a document is logged and yields a plain 500, never the error text."""
    with mock.patch.object(
        backend, "delete_document", side_effect=RuntimeError("secret-internal-error")
    ):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(backend.remove_document("doc_1"))

    assert exc_info.value.status_code == 500
    assert exc_info.value.detail == "Couldn't delete the document."
    assert _logged_with_traceback(caplog, "secret-internal-error")


def test_a_used_up_course_key_says_what_to_do() -> None:
    """The one failure a student can fix gets its own message, without the service's text."""
    import httpx2
    from openai import APIStatusError

    request = httpx2.Request("POST", "https://example.com/v1/embeddings")
    refused = APIStatusError(
        "secret-internal-error", response=httpx2.Response(402, request=request), body=None
    )
    with mock.patch.object(backend, "generate_embedding", side_effect=refused):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(backend.chat(backend.ChatRequest(message="hello")))

    assert exc_info.value.status_code == 402
    assert exc_info.value.detail == backend.KEY_RAN_OUT
    assert "own OpenAI key" in str(exc_info.value.detail)
