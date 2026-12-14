/**
 * Minimal RFC 4180 CSV parser (what Google Sheets and Excel export): commas,
 * double-quoted cells, "" for a literal quote, newlines inside quotes, CRLF or
 * LF, optional BOM. Returns rows of cells. Fully blank rows are skipped but
 * keep their row number via `rowNumbers`.
 */
export interface ParsedCsv {
  rows: string[][];
  /** The spreadsheet row number (header is 1) for each entry in `rows`. */
  rowNumbers: number[];
}

export function parseCsv(text: string): ParsedCsv {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let sawAnything = false;
  let rowNo = 1;

  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== "")) {
      rows.push(row);
      rowNumbers.push(rowNo);
    }
    row = [];
    cell = "";
    sawAnything = false;
    rowNo++;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
      sawAnything = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
      sawAnything = true;
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else {
      cell += ch;
      sawAnything = true;
    }
  }
  if (inQuotes) throw new Error("The file ends inside a quoted cell: there is a quote mark with no closing quote.");
  if (sawAnything || cell !== "" || row.length) endRow();
  return { rows, rowNumbers };
}
