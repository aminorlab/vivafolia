// Reading and writing CSV (RFC 4180): commas, "quoted, cells", "" for a quote inside quotes, and a line break inside
// quotes stays in the cell. Plain functions with no browser or server parts, so the import screen (to build "Download
// errors as CSV") and the Worker (to check the file) use the same code.

/** Removes the byte-order mark Excel adds to "CSV UTF-8" files, so the first column name still matches. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** The file as rows of cells. Blank lines are left out. */
export function parseCsv(input: string): string[][] {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let touched = false; // anything on this line yet, so a blank line is not a row

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (touched || row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    touched = false;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"' && cell === '') {
      quoted = true;
      touched = true;
    } else if (c === ',') {
      endCell();
      touched = true;
    } else if (c === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else if (c === '\n') {
      endRow();
    } else {
      cell += c;
      touched = true;
    }
  }
  if (cell !== '' || row.length > 0 || touched) endRow();
  return rows;
}

/** One cell as it is written in a file: quoted only when it has to be. */
export function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Rows of cells as CSV text, with a line break after every row. */
export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
