import { createHash } from "node:crypto";
import { opendirSync } from "node:fs";
import { join } from "node:path";
import { normHeader, parseCsv } from "./csv.js";
import { SCHEMAS, type ExportSchema } from "./schemas.js";
import type { ExportInput, Meta, Row } from "./types.js";
import { decodeExport, MAX_EXPORT_BYTES, parseStrictJson, readBounded, readJson } from "./io.js";
import { parseSapDate } from "./dates.js";

export interface LoadedExports { meta: Meta; inputs: Map<string, ExportInput> }
const MAX_FILES = 1024;
const MAX_ROWS = 20_000;
const MAX_FIELD = 128 * 1024;
const META_KEYS = new Set(["system", "client", "environment", "collectedAt", "collectedBy", "hostname", "scope", "zeroRowExports"]);

export function validateMeta(value: unknown): Meta {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid metadata object.");
  const raw = value as Record<string, unknown>;
  const out: Meta = {};
  for (const [key, v] of Object.entries(raw)) {
    if (!META_KEYS.has(key)) throw new Error("Unknown metadata field.");
    if (key === "zeroRowExports") {
      if (!Array.isArray(v) || v.some((id) => typeof id !== "string" || !SCHEMAS.some((s) => s.id === id)) ||
        new Set(v).size !== v.length) throw new Error("Invalid zeroRowExports.");
      out.zeroRowExports = v as string[]; continue;
    }
    if (typeof v !== "string" || v.length > 256 || /[\x00-\x1f\x7f]/.test(v)) throw new Error("Invalid metadata field.");
    if (key === "environment") {
      const env = v.trim().toLowerCase();
      if (env !== "production" && env !== "non-production") throw new Error("Invalid metadata environment.");
      out.environment = env; continue;
    }
    if (key === "collectedAt" && !parseSapDate(v)) throw new Error("Invalid metadata collection date.");
    (out as Record<string, unknown>)[key] = v.trim();
  }
  return out;
}

function headerMap(schema: ExportSchema, headers: string[], input: ExportInput): Map<string, string> {
  const map = new Map<string, string>(), seen = new Set<string>(), mapped = new Set<string>();
  let unknown = 0;
  for (const header of headers) {
    const normalized = normHeader(header);
    if (!normalized || seen.has(normalized)) throw new Error("Empty or duplicate normalized header.");
    seen.add(normalized);
    const col = schema.columns.find((c) => [c.name, ...c.aliases].some((a) => normHeader(a) === normalized));
    if (!col) { unknown++; continue; }
    if (mapped.has(col.name)) throw new Error("Conflicting header aliases.");
    mapped.add(col.name); map.set(header, col.name);
  }
  if (unknown && !input.warnings.includes("Unknown column(s) ignored.")) input.warnings.push("Unknown column(s) ignored.");
  for (const c of schema.columns) if (c.required && !mapped.has(c.name)) {
    throw new Error(`Missing required column "${c.name}".`);
  }
  return map;
}
function normalizeRow(schema: ExportSchema, raw: Record<string, unknown>, map: Map<string, string>): Row {
  const out: Row = Object.create(null) as Row;
  for (const [header, col] of map) {
    const value = raw[header];
    if (value === null || value === undefined) out[col] = "";
    else if (typeof value === "string" && value.length <= MAX_FIELD && !value.includes("\0")) out[col] = value.trim();
    else if (typeof value === "number" && Number.isFinite(value) && col !== "client") out[col] = String(value);
    else throw new Error("Unsupported row value type.");
  }
  for (const c of schema.columns) if (c.required && !out[c.name]) throw new Error(`Missing required value "${c.name}".`);
  return out;
}
function addRow(rows: Row[], seen: Set<string>, row: Row): void {
  if (rows.length >= MAX_ROWS) throw new Error("Row limit.");
  const key = JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)));
  if (seen.has(key)) throw new Error("Duplicate normalized row.");
  seen.add(key); rows.push(row);
}
export function loadExports(dir: string): LoadedExports {
  const handle = opendirSync(dir);
  const files: string[] = [];
  try {
    let entry;
    while ((entry = handle.readSync()) !== null) {
      if (files.length >= MAX_FILES) throw new Error("Input directory entry limit.");
      files.push(entry.name);
    }
  } finally { handle.closeSync(); }
  let meta: Meta = {};
  const metaFiles = files.filter((f) => f.toLowerCase() === "meta.json");
  if (metaFiles.length > 1) throw new Error("Multiple metadata files.");
  if (metaFiles.length) meta = validateMeta(readJson(join(dir, metaFiles[0]), 64 * 1024));
  let totalBytes = 0, totalRows = 0;
  const inputs = new Map<string, ExportInput>();
  for (const schema of SCHEMAS) {
    const input: ExportInput = { id: schema.id, fileName: null, present: false, rows: [], warnings: [], errors: [], sha256: null };
    inputs.set(schema.id, input);
    const matches = files.filter((f) => new RegExp(`^${schema.fileBase}\\.(csv|json|txt|tsv)$`, "i").test(f));
    if (!matches.length) continue;
    input.present = true;
    if (matches.length !== 1) { input.errors.push("Multiple files match this export."); continue; }
    const file = matches[0];
    input.fileName = file;
    try {
      const raw = readBounded(join(dir, file), Math.min(16 * 1024 * 1024, MAX_EXPORT_BYTES - totalBytes));
      totalBytes += raw.length;
      input.sha256 = createHash("sha256").update(raw).digest("hex");
      const text = decodeExport(raw);
      const seen = new Set<string>();
      if (/\.json$/i.test(file)) {
        let parsed: unknown;
        try { parsed = parseStrictJson(text); } catch { throw new Error("Invalid JSON export."); }
        if (!Array.isArray(parsed) || parsed.length > MAX_ROWS) throw new Error("JSON export must be a bounded array.");
        for (let i = 0; i < parsed.length; i++) {
          try {
            const row = parsed[i];
            if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Non-object row.");
            const map = headerMap(schema, Object.keys(row), input);
            addRow(input.rows, seen, normalizeRow(schema, row, map));
          } catch { input.errors.push(`Invalid JSON row ${i + 1}.`); if (input.errors.length >= 25) break; }
        }
        if (!parsed.length && !meta.zeroRowExports?.includes(schema.id)) input.errors.push("Zero rows not attested.");
      } else {
        const table = parseCsv(text, /\.tsv$/i.test(file) ? "\t" : undefined);
        if (!table.length) throw new Error("Empty file without header.");
        const headers = table[0].map((h) => h.trim());
        const map = headerMap(schema, headers, input);
        for (let i = 1; i < table.length; i++) {
          try {
            if (table[i].length !== headers.length) throw new Error("Ragged row.");
            const row = Object.fromEntries(headers.map((h, idx) => [h, table[i][idx]]));
            addRow(input.rows, seen, normalizeRow(schema, row, map));
          } catch { input.errors.push(`Invalid delimited row ${i + 1}.`); if (input.errors.length >= 25) break; }
        }
        if (table.length === 1 && !meta.zeroRowExports?.includes(schema.id)) input.errors.push("Zero rows not attested.");
      }
      if (totalRows + input.rows.length > 50_000) {
        input.rows = []; input.errors.push("Aggregate export row limit.");
      } else totalRows += input.rows.length;
    } catch (e) {
      const message = (e as Error).message;
      // Only explicitly generated schema messages are safe. Never include
      // parser exception snippets, raw paths or input text.
      input.errors.push(/^Missing required column "[A-Za-z]+".$/.test(message) ? message : "Export could not be validated.");
    }
  }
  return { meta, inputs };
}
