"""Tests for finding the pictures and charts an upload holds."""

from __future__ import annotations

import asyncio
import io

import fitz  # PyMuPDF
import pytest
from docx import Document
from docx.shared import Inches as DocxInches
from fastapi import HTTPException
from PIL import Image
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches

from serverless.backend import index as backend


def _png(size: int = 200) -> bytes:
    """A plain square PNG picture."""
    out = io.BytesIO()
    Image.new("RGB", (size, size), (200, 30, 30)).save(out, format="PNG")
    return out.getvalue()


def _draw_bar_chart(page: fitz.Page) -> None:
    """Draw a bar chart with vector shapes: two axes and four bars."""
    page.draw_line((100, 500), (100, 300))
    page.draw_line((100, 500), (400, 500))
    for i, height in enumerate((60, 120, 90, 160)):
        x = 120 + i * 70
        page.draw_rect(fitz.Rect(x, 500 - height, x + 40, 500), fill=(0.2, 0.4, 0.8))


def _draw_table(page: fitz.Page) -> None:
    """Draw a ruled 4x3 table with text in every cell."""
    top, left, row_h, col_w = 300, 100, 30, 100
    for r in range(5):
        page.draw_line((left, top + r * row_h), (left + 3 * col_w, top + r * row_h))
    for c in range(4):
        page.draw_line((left + c * col_w, top), (left + c * col_w, top + 4 * row_h))
    for r in range(4):
        for c in range(3):
            page.insert_text((left + c * col_w + 5, top + r * row_h + 20), f"r{r}c{c}")


def _pdf() -> bytes:
    """Four pages: a picture, a drawn chart, a ruled table, and a tiny logo, each with text."""
    doc = fitz.open()
    for _ in range(4):
        doc.new_page().insert_text((72, 72), "Some text on this page")
    doc[0].insert_image(fitz.Rect(100, 150, 400, 450), stream=_png())
    _draw_bar_chart(doc[1])
    _draw_table(doc[2])
    doc[3].insert_image(fitz.Rect(500, 20, 530, 50), stream=_png(20))
    return doc.tobytes()


def test_pdf_reports_pictures_and_drawn_charts_by_page() -> None:
    """A picture and a drawn chart are found on their pages; a table and a logo aren't."""
    unread = backend._pdf_unread_visuals(_pdf())

    assert unread["unit"] == "page"
    assert unread["pictures"] == [1]
    assert unread["charts"] == [2]
    assert unread["charts_are_guesses"] is True
    assert unread["charts_checked_through"] is None


def test_pdf_reports_a_scanned_page_but_not_a_background() -> None:
    """A full-page picture with no text is a scan; the same picture under text is a background."""
    doc = fitz.open()
    doc.new_page().insert_image(doc[0].rect, stream=_png())
    background = doc.new_page()
    background.insert_image(background.rect, stream=_png())
    background.insert_text((72, 72), "Text over a background")

    assert backend._pdf_unread_visuals(doc.tobytes())["pictures"] == [1]


def test_pdf_picture_stored_as_strips_counts_once() -> None:
    """A picture saved as 30 thin strips (as Word's PDF export does) is one picture, not 30 logos."""
    doc = fitz.open()
    page = doc.new_page()
    strip = _png()
    for i in range(30):
        top = 72 + i * 15.84
        page.insert_image(fitz.Rect(72, top, 336, top + 15.84), stream=strip)

    assert backend._pdf_unread_visuals(doc.tobytes())["pictures"] == [1]


def test_pdf_chart_guessing_stops_at_the_time_limit(monkeypatch) -> None:
    """Out of time, charts aren't guessed at, and the report says which pages were checked."""
    monkeypatch.setattr(backend, "PDF_CHART_SCAN_SECONDS", -1.0)

    unread = backend._pdf_unread_visuals(_pdf())

    assert unread["charts"] == []
    assert unread["charts_checked_through"] == 0
    assert unread["pictures"] == [1]


def _deck() -> bytes:
    """Three slides: a picture and a chart; a grouped picture; a small icon."""
    prs = Presentation()
    blank = prs.slide_layouts[6]
    picture = io.BytesIO(_png())

    first = prs.slides.add_slide(blank)
    first.shapes.add_picture(picture, Inches(0.5), Inches(0.5), Inches(4), Inches(4))
    chart_data = CategoryChartData()
    chart_data.categories = ["Q1", "Q2"]
    chart_data.add_series("Revenue", (1.0, 2.0))
    first.shapes.add_chart(
        XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(5), Inches(1), Inches(4), Inches(3), chart_data
    )

    second = prs.slides.add_slide(blank)
    group = second.shapes.add_group_shape()
    group.shapes.add_picture(io.BytesIO(_png()), Inches(1), Inches(1), Inches(4), Inches(4))

    third = prs.slides.add_slide(blank)
    third.shapes.add_picture(io.BytesIO(_png(20)), Inches(9), Inches(0.1), Inches(0.3))

    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def test_pptx_reports_pictures_and_charts_by_slide_including_groups() -> None:
    """Pictures are found, also inside groups; an icon isn't, nor a chart read as numbers."""
    unread = backend._pptx_unread_visuals(_deck())

    assert unread["unit"] == "slide"
    assert unread["pictures"] == [1, 2]
    assert unread["charts"] == []
    assert unread["charts_are_guesses"] is False


def test_docx_counts_pictures_but_not_small_icons() -> None:
    """Word has no fixed pages: pictures are counted, and an icon-sized one is skipped."""
    doc = Document()
    doc.add_paragraph("Body text")
    doc.add_picture(io.BytesIO(_png()), width=DocxInches(4))
    doc.add_picture(io.BytesIO(_png()), width=DocxInches(3))
    doc.add_picture(io.BytesIO(_png(20)), width=DocxInches(0.2))
    out = io.BytesIO()
    doc.save(out)

    unread = backend._docx_unread_visuals(out.getvalue())

    assert unread["unit"] is None
    assert unread["pictures"] == [None, None]
    assert unread["charts"] == []


class _Upload:
    """A stand-in upload: a filename and a file to read."""

    def __init__(self, content: bytes, filename: str) -> None:
        self.file = io.BytesIO(content)
        self.filename = filename


def test_find_unread_visuals_picks_the_reader_and_rewinds_the_file() -> None:
    """The file's type picks the reader, and the file is left ready to read again."""
    upload = _Upload(_deck(), "Week 1/Deck.PPTX")

    unread = backend.find_unread_visuals(upload)

    assert unread is not None
    assert unread["pictures"] == [1, 2]
    assert upload.file.tell() == 0


def _photo_only_files() -> list[_Upload]:
    """A PDF and a Word file that each hold one photo and no text."""
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_image(fitz.Rect(72, 72, 500, 700), stream=_png())
    doc = Document()
    doc.add_picture(io.BytesIO(_png()), width=DocxInches(5))
    docx = io.BytesIO()
    doc.save(docx)
    return [_Upload(pdf.tobytes(), "photo.pdf"), _Upload(docx.getvalue(), "photo.docx")]


@pytest.mark.parametrize("upload", _photo_only_files(), ids=lambda u: u.filename)
def test_a_file_with_only_a_photo_says_what_it_holds(
    upload: _Upload, monkeypatch: pytest.MonkeyPatch
) -> None:
    """If the photo can't be read, the upload is refused, and the message names the picture instead of a bare 'no content'."""
    monkeypatch.setattr(backend.config, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(backend.config, "PINECONE_API_KEY", "pc-test")

    async def fails(*_: object) -> str:
        raise ValueError

    monkeypatch.setattr(backend, "_describe_visual", fails)

    with pytest.raises(HTTPException) as refused:
        asyncio.run(backend._extract_and_dedupe(upload, upload.filename))

    assert refused.value.status_code == 400
    assert "no text the copilot can read. It holds only 1 picture." in refused.value.detail


def test_find_unread_visuals_skips_text_files_and_never_raises() -> None:
    """Text files have no pictures; a broken file is logged, not raised, so the upload goes on."""
    assert backend.find_unread_visuals(_Upload(b"notes", "notes.txt")) is None
    assert backend.find_unread_visuals(_Upload(b"not a pdf", "broken.pdf")) is None
    assert backend.find_unread_visuals(object()) is None
