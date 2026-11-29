"""Tests for slide-deck (PPTX) text extraction."""

from __future__ import annotations

import io

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches

from serverless.backend import index as backend


def _deck_with_chart_and_table() -> bytes:
    """Build a one-slide deck with a text box, then a chart, then a table."""
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank layout
    box = slide.shapes.add_textbox(Inches(0.5), Inches(0.2), Inches(8), Inches(1))
    box.text_frame.text = "Quarterly revenue"

    chart_data = CategoryChartData()
    chart_data.categories = ["Q1", "Q2"]
    chart_data.add_series("Revenue", (1.0, 2.0))
    slide.shapes.add_chart(
        XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.5), Inches(1.2), Inches(4), Inches(3), chart_data
    )

    table = slide.shapes.add_table(2, 2, Inches(5), Inches(1.2), Inches(4), Inches(1)).table
    cells = {(0, 0): "Region", (0, 1): "Share", (1, 0): "EMEA", (1, 1): "40%"}
    for (row, col), value in cells.items():
        table.cell(row, col).text = value

    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def test_pptx_with_a_chart_still_extracts_text_and_tables():
    """A chart (a graphic frame without a table) doesn't stop a deck's text and tables being read."""
    text = backend._extract_pptx_text(_deck_with_chart_and_table())

    assert "Quarterly revenue" in text
    assert "Region\tShare" in text
    assert "EMEA\t40%" in text
