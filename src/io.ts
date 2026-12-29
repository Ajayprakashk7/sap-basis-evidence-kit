import { constants, closeSync, fstatSync, lstatSync, openSync, readSync } from "node:fs";

export const MAX_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_EXPORT_BYTES = 64 * 1024 * 1024;
/** No links/devices/FIFOs. Read a bounded, stable regular file. No raw path in errors. */
export function readBounded(file: string, max = MAX_FILE_BYTES): Buffer {
  const before = lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || before.size > max) throw new Error("Unsupported or oversized input file.");
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const first = fstatSync(fd);
    if (!first.isFile() || first.dev !== before.dev || first.ino !== before.ino || first.size !== before.size) {
      throw new Error("Input changed before read.");
    }
    const data = Buffer.alloc(first.size), probe = Buffer.alloc(1);
    let pos = 0;
    while (pos < data.length) {
      const n = readSync(fd, data, pos, data.length - pos, null);
      if (!n) throw new Error("Input changed during read.");
      pos += n;
    }
    if (readSync(fd, probe, 0, 1, null) !== 0) throw new Error("Input grew during read.");
    const after = fstatSync(fd);
    if (first.size !== after.size || first.mtimeMs !== after.mtimeMs || first.ctimeMs !== after.ctimeMs) {
      throw new Error("Input changed during read.");
    }
    return data;
  } finally { closeSync(fd); }
}
export function decodeExport(data: Buffer): string {
  let encoding = "utf-8";
  if (data[0] === 0xff && data[1] === 0xfe) encoding = "utf-16le";
  else if (data[0] === 0xfe && data[1] === 0xff) encoding = "utf-16be";
  const text = new TextDecoder(encoding, { fatal: true }).decode(data);
  if (text.includes("\0")) throw new Error("Unsupported encoding or NUL character.");
  return text;
}
export function readJson(file: string, max = MAX_FILE_BYTES): unknown {
  try { return parseStrictJson(decodeExport(readBounded(file, max))); }
  catch { throw new Error("Invalid, unreadable or oversized JSON input."); }
}

/** JSON grammar with bounded nesting and duplicate-key rejection. */
export function parseStrictJson(text: string): unknown {
  let pos = 0;
  const ws = () => { while (pos < text.length && /[\t\r\n ]/.test(text[pos])) pos++; };
  const fail = (): never => { throw new Error("Invalid JSON or duplicate key."); };
  const str = (): string => {
    if (text[pos++] !== '"') return fail();
    const start = pos - 1;
    while (pos < text.length) {
      const ch = text[pos++];
      if (ch === "\\") { if (pos >= text.length) return fail(); pos++; }
      else if (ch === '"') {
        try { return JSON.parse(text.slice(start, pos)) as string; } catch { return fail(); }
      }
    }
    return fail();
  };
  const value = (depth: number): unknown => {
    if (depth > 32) return fail();
    ws(); const ch = text[pos];
    if (ch === '"') return str();
    if (ch === "{") {
      pos++; ws(); const obj: Record<string, unknown> = Object.create(null);
      if (text[pos] === "}") { pos++; return obj; }
      for (;;) {
        ws(); const key = str(); ws();
        if (Object.hasOwn(obj, key) || text[pos++] !== ":") return fail();
        obj[key] = value(depth + 1); ws();
        const sep = text[pos++];
        if (sep === "}") return obj;
        if (sep !== ",") return fail();
      }
    }
    if (ch === "[") {
      pos++; ws(); const arr: unknown[] = [];
      if (text[pos] === "]") { pos++; return arr; }
      for (;;) {
        if (arr.length >= 100_001) return fail();
        arr.push(value(depth + 1)); ws();
        const sep = text[pos++];
        if (sep === "]") return arr;
        if (sep !== ",") return fail();
      }
    }
    const token = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(pos))?.[0];
    if (!token) return fail();
    pos += token.length;
    const result: unknown = JSON.parse(token);
    if (typeof result === "number" && !Number.isFinite(result)) return fail();
    return result;
  };
  const result = value(0); ws();
  if (pos !== text.length) return fail();
  return result;
}
