"""Minimal XLSX reader (stdlib only — no openpyxl dependency)."""

from __future__ import annotations

import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def read_xlsx_sheet(path: Path, sheet_index: int = 0) -> list[list[str]]:
    """Return rows from the first (or indexed) worksheet as string cells."""
    with zipfile.ZipFile(path) as archive:
        shared_strings = _load_shared_strings(archive)
        sheet_path = _resolve_sheet_path(archive, sheet_index)
        return _read_sheet_xml(archive.read(sheet_path), shared_strings)


def _load_shared_strings(archive: zipfile.ZipFile) -> list[str]:
    if "xl/sharedStrings.xml" not in archive.namelist():
        return []
    root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
    strings: list[str] = []
    for item in root.findall("m:si", _NS):
        parts = [node.text or "" for node in item.findall(".//m:t", _NS)]
        strings.append("".join(parts))
    return strings


def _resolve_sheet_path(archive: zipfile.ZipFile, sheet_index: int) -> str:
    workbook = ET.fromstring(archive.read("xl/workbook.xml"))
    sheets = workbook.findall("m:sheets/m:sheet", _NS)
    if sheet_index >= len(sheets):
        raise ValueError(f"Worksheet index {sheet_index} out of range ({len(sheets)} sheets)")

    rel_id = sheets[sheet_index].attrib.get(f"{{{_REL_NS}}}id")
    rels = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
    target = next(rel.attrib["Target"] for rel in rels if rel.attrib["Id"] == rel_id)
    return "xl/" + target.lstrip("/")


def _read_sheet_xml(raw: bytes, shared_strings: list[str]) -> list[list[str]]:
    root = ET.fromstring(raw)
    sparse: dict[int, dict[int, str]] = {}
    for cell in root.findall(".//m:sheetData/m:row/m:c", _NS):
        ref = cell.attrib.get("r", "")
        match = re.match(r"([A-Z]+)(\d+)", ref)
        if not match:
            continue
        col_idx = _column_index(match.group(1))
        row_idx = int(match.group(2))
        sparse.setdefault(row_idx, {})[col_idx] = _cell_value(cell, shared_strings)

    if not sparse:
        return []

    max_row = max(sparse)
    max_col = max(max(cols) for cols in sparse.values())
    return [
        [sparse.get(row, {}).get(col, "") for col in range(max_col + 1)]
        for row in range(1, max_row + 1)
    ]


def _column_index(column: str) -> int:
    value = 0
    for char in column:
        value = value * 26 + (ord(char) - 64)
    return value - 1


def _cell_value(cell: ET.Element, shared_strings: list[str]) -> str:
    cell_type = cell.attrib.get("t")
    if cell_type == "inlineStr":
        inline = cell.find("m:is/m:t", _NS)
        return inline.text or "" if inline is not None else ""

    value_node = cell.find("m:v", _NS)
    if value_node is None or value_node.text is None:
        return ""

    raw = value_node.text
    if cell_type == "s":
        return shared_strings[int(raw)]
    return raw
