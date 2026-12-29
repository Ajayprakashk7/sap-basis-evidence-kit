import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { normHeader, parseCsv } from "./csv.js";
import { SCHEMAS, type ExportSchema } from "./schemas.js";
import type { ExportInput, Meta, Row } from "./types.js";

export interface LoadedExports { meta: Meta; inputs: Map<string, ExportInput> }

function mapRows(schema: ExportSchema, rawRows: Array<Record<string, unknown>>, input: ExportInput): Row[] {
  if (rawRows.length === 0) return [];
  const headerMap = new Map<string, string>();
  const known = new Set<string>();
  for (const c of schema.columns) {
    known.add(normHeader(c.name));
    for (const a of c.aliases) known.add(normHeader(a));
  }
  for (const key of Object.keys(rawRows[0])) {
    const n = normHeader(key);
    const col = schema.columns.find((c) => normHeader(c.name) === n || c.aliases.some((a) => normHeader(a) === n));
    if (col) headerMap.set(key, col.name);
    else input.warnings.push(`Unknown column "${key}" ignored. Known columns: ${schema.columns.map((c) => c.name).join(", ")}.`);
  }
  const presentCols = new Set(headerMap.values());
  for (const c of schema.columns) {
    if (c.required && !presentCols.has(c.name)) {
      input.errors.push(
        `Missing required column "${c.name}" (aliases: ${[c.name, ...c.aliases].join("/")}). ` +
        `Found columns: ${Object.keys(rawRows[0]).join(", ") || "(none)"}. Export hint: ${schema.exportHint}`);
    }
  }
  if (input.errors.length > 0) return [];
  return rawRows.map((r) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(r)) {
      const mapped = headerMap.get(k);
      if (mapped) out[mapped] = v === null || v === undefined ? "" : String(v).trim();
    }
    return out;
  }).filter((r) => Object.values(r).some((v) => v !== ""));
}

export function loadExports(dir: string): LoadedExports {
  if (!existsSync(dir)) throw new Error(`Input folder not found: ${dir}`);
  const files = readdirSync(dir);
  let meta: Meta = {};
  const metaFile = files.find((f) => f.toLowerCase() === "meta.json");
  if (metaFile) {
    try { meta = JSON.parse(readFileSync(join(dir, metaFile), "utf8")) as Meta; }
    catch (e) { throw new Error(`meta.json is not valid JSON: ${(e as Error).message}`); }
  }
  const inputs = new Map<string, ExportInput>();
  for (const schema of SCHEMAS) {
    const input: ExportInput = { id: schema.id, fileName: null, present: false, rows: [], warnings: [], errors: [], sha256: null };
    const file = files.find((f) => new RegExp(`^${schema.fileBase}\\.(csv|json|txt|tsv)$`, "i").test(f));
    if (!file) { inputs.set(schema.id, input); continue; }
    input.present = true;
    input.fileName = file;
    const raw = readFileSync(join(dir, file));
    input.sha256 = createHash("sha256").update(raw).digest("hex");
    const text = raw.toString("utf8");
    try {
      if (/\.json$/i.test(file)) {
        const parsed = JSON.parse(text) as unknown;
        if (!Array.isArray(parsed)) throw new Error("JSON export must be an array of row objects.");
        input.rows = mapRows(schema, parsed as Array<Record<string, unknown>>, input);
      } else {
        const table = parseCsv(text, /\.tsv$/i.test(file) ? "\t" : undefined);
        if (table.length === 0) { input.warnings.push("File is empty; treated as zero rows."); }
        else {
          const headers = table[0].map((h) => h.trim());
          const rawRows = table.slice(1).map((cells) => {
            const obj: Record<string, unknown> = {};
            headers.forEach((h, idx) => { obj[h] = cells[idx] ?? ""; });
            return obj;
          });
          input.rows = mapRows(schema, rawRows, input);
        }
      }
    } catch (e) {
      input.errors.push(`Could not parse ${file}: ${(e as Error).message}`);
    }
    inputs.set(schema.id, input);
  }
  return { meta, inputs };
}
