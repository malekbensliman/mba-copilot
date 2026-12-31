"""Tests for reading pictures and charts at upload, with a stand-in for the AI model."""

from __future__ import annotations

import asyncio
import base64
import io
from types import SimpleNamespace
from typing import Any
from unittest import mock

import pytest
from PIL import Image

from serverless.backend import index as backend

from .test_unread_visuals import _deck, _pdf, _photo_only_files, _Upload


@pytest.fixture(autouse=True)
def _keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")


def _model(answer: Any) -> mock.MagicMock:
    """A stand-in for AsyncOpenAI: ``answer`` is a text, or a function called per request."""
    client = mock.MagicMock()

    async def create(**request: Any) -> Any:
        text = answer(request) if callable(answer) else answer
        if isinstance(text, Exception):
            raise text
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text))])

    client.chat.completions.create = mock.MagicMock(side_effect=create)
    return client


def _extract(upload: _Upload, client: mock.MagicMock) -> dict[str, Any]:
    with mock.patch("openai.AsyncOpenAI", return_value=client):
        return asyncio.run(backend._extract_and_dedupe(upload, upload.filename))


def _image(request: dict[str, Any]) -> Image.Image:
    part = request["messages"][1]["content"][0]
    head, data = part["image_url"]["url"].split(",")
    assert head == "data:image/jpeg;base64"
    return Image.open(io.BytesIO(base64.b64decode(data)))


def test_pdf_pages_with_visuals_are_described_and_searchable() -> None:
    """The page with a picture and the one with a drawn chart are read, and only those."""
    client = _model("Sales rose to 160.")

    result = _extract(_Upload(_pdf(), "a.pdf"), client)

    calls = client.chat.completions.create.call_args_list
    assert len(calls) == 2
    assert max(_image(calls[0].kwargs).size) == backend.VISUAL_MAX_SIDE
    texts = [c["text"] for c in result["chunks"]]
    assert texts[1:] == [
        f"[Page {n}: pictures and charts, described by AI]\nSales rose to 160." for n in (1, 2)
    ]
    assert [c["chunk_index"] for c in result["chunks"]] == list(range(result["total_chunks"]))
    assert result["unread"]["pictures"] == result["unread"]["charts"] == []


@pytest.mark.parametrize("upload", _photo_only_files(), ids=lambda u: u.filename)
def test_a_file_with_only_a_photo_can_be_uploaded(upload: _Upload) -> None:
    """A scan or photo without any text becomes searchable through its description."""
    result = _extract(upload, _model("A scanned memo: budget is 40."))

    assert result["total_chunks"] == 1
    assert result["chunks"][0]["text"].endswith("A scanned memo: budget is 40.")


def test_pptx_pictures_are_described_and_chart_numbers_are_text() -> None:
    """Large pictures go to the model; a chart's own numbers are used instead."""
    client = _model("A factory.")

    result = _extract(_Upload(_deck(), "deck.pptx"), client)

    assert client.chat.completions.create.call_count == 2
    text = "\n".join(c["text"] for c in result["chunks"])
    assert "Revenue: Q1 = 1; Q2 = 2" in text
    assert "[Slide 2: pictures and charts, described by AI]\nA factory." in text
    assert result["unread"]["pictures"] == result["unread"]["charts"] == []


def test_what_fails_is_reported_and_the_upload_goes_on() -> None:
    """One page fails: the others and the text are kept, and that page is reported."""
    answers = iter([ValueError("no"), "A bar chart."])

    result = _extract(_Upload(_pdf(), "a.pdf"), _model(lambda _: next(answers)))

    assert result["unread"]["pictures"] == [1]
    assert result["unread"]["charts"] == []
    assert result["total_chunks"] == 2


def test_decoration_adds_nothing_and_is_not_reported() -> None:
    """The model answers NONE for decoration: no passage, no warning."""
    result = _extract(_Upload(_pdf(), "a.pdf"), _model("NONE"))

    assert result["total_chunks"] == 1
    assert result["unread"]["pictures"] == []


def test_limits_on_number_and_time(monkeypatch: pytest.MonkeyPatch) -> None:
    """Past the limit of images, or out of time, the rest is reported as unread."""
    monkeypatch.setattr(backend.config, "VISUALS_PER_FILE", 1)
    result = _extract(_Upload(_pdf(), "a.pdf"), _model("Read."))
    assert result["unread"]["charts"] == [2]

    async def slow(*_: object) -> str:
        await asyncio.sleep(30)
        return ""

    monkeypatch.setattr(backend, "_describe_visual", slow)
    monkeypatch.setattr(backend.config, "VISUALS_SECONDS", 0.05)
    result = _extract(_Upload(_pdf(), "a.pdf"), _model(""))
    assert result["unread"]["pictures"] == [1]
    assert result["unread"]["charts"] == [2]


def test_long_descriptions_keep_their_source_on_every_piece() -> None:
    """A dense scan is split, and each passage still says where it comes from."""
    result = _extract(_photo_only_files()[0], _model("word " * 1500))

    assert result["total_chunks"] > 1
    assert all(c["text"].startswith("[Page 1: ") for c in result["chunks"])


def test_transparent_pictures_get_a_white_background() -> None:
    """Black text on a transparent picture must not end up on black."""
    out = io.BytesIO()
    Image.new("RGBA", (3000, 100), (0, 0, 0, 0)).save(out, format="PNG")

    image = Image.open(io.BytesIO(backend._to_jpeg(out.getvalue())))

    assert image.size[0] == backend.VISUAL_MAX_SIDE
    assert image.getpixel((5, 5)) == (255, 255, 255)
