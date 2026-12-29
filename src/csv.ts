/** Strict comma, semicolon and tab delimited exports, with BOM/CRLF/quotes. */
const DELIMITERS = [";", "\t", ","];
const MAX_ROWS = 20_001;
const MAX_COLUMNS = 256;
const MAX_FIELD = 128 * 1024;

export function detectDelimiter(text: string): string {
  const src = text.replace(/^\uFEFF/, "").replace(/^sep=[;,\t]\r?\n/i, "");
  const counts = new Map(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"') {
      if (quoted && src[i + 1] === '"') { i++; continue; }
      quoted = !quoted;
    } else if (!quoted) {
      if (ch === "\r" || ch === "\n") break;
      if (counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
    }
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === 0) return ",";
  if (ranked[0][1] === ranked[1][1]) throw new Error("Ambiguous delimiter.");
  return ranked[0][0];
}

export function parseCsv(text: string, delimiter?: string): string[][] {
  if (text.includes("\0")) throw new Error("Invalid NUL character.");
  let src = text.replace(/^\uFEFF/, "");
  const declaration = src.match(/^sep=([;,\t])\r?\n/i);
  if (declaration) {
    if (delimiter && delimiter !== declaration[1]) throw new Error("Conflicting delimiter declaration.");
    delimiter = declaration[1]; src = src.slice(declaration[0].length);
  }
  const delim = delimiter ?? detectDelimiter(src);
  if (!DELIMITERS.includes(delim)) throw new Error("Unsupported delimiter.");
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closed = false, started = false;
  const endField = () => {
    if (field.length > MAX_FIELD || row.length >= MAX_COLUMNS) throw new Error("CSV field/column limit.");
    row.push(field); field = ""; closed = false;
  };
  const endRow = () => {
    if (started || row.length > 0 || field.length > 0) {
      endField();
      if (rows.length >= MAX_ROWS) throw new Error("CSV row limit.");
      rows.push(row);
    }
    row = []; started = false; closed = false; field = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else field += ch;
    } else if (ch === delim) { started = true; endField(); }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else if (closed) throw new Error("Unexpected text after closing quote.");
    else if (ch === '"') {
      if (field !== "") throw new Error("Unexpected quote in unquoted field.");
      quoted = true; started = true;
    } else { field += ch; started = true; }
    if (field.length > MAX_FIELD) throw new Error("CSV field limit.");
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  endRow();
  return rows;
}

export function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}
