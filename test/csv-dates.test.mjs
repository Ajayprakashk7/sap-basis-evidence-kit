import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv, detectDelimiter, parseSapDate } from "../dist/index.js";

test("semicolon delimiter with quoted comma field", () => {
  const rows = parseCsv('a;b;c\n1;"x, y";3\n');
  assert.deepEqual(rows, [["a", "b", "c"], ["1", "x, y", "3"]]);
});
test("comma delimiter, escaped quotes, CRLF, BOM", () => {
  const rows = parseCsv("\uFEFFa,b\r\n\"say \"\"hi\"\"\",2\r\n");
  assert.deepEqual(rows, [["a", "b"], ['say "hi"', "2"]]);
});
test("tab delimiter detected", () => {
  assert.equal(detectDelimiter("a\tb\tc"), "\t");
  assert.deepEqual(parseCsv("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});
test("embedded newline in quoted field", () => {
  assert.deepEqual(parseCsv('a,b\n"line1\nline2",2'), [["a", "b"], ["line1\nline2", "2"]]);
});
test("empty lines skipped, trailing newline ok", () => {
  assert.deepEqual(parseCsv("a,b\n\n1,2\n"), [["a", "b"], ["1", "2"]]);
});
test("SAP date formats", () => {
  assert.equal(parseSapDate("30.12.2026").toISOString(), "2026-12-30T00:00:00.000Z");
  assert.equal(parseSapDate("20261230", "071530").toISOString(), "2026-12-30T07:15:30.000Z");
  assert.equal(parseSapDate("2026-12-30 07:15:30").toISOString(), "2026-12-30T07:15:30.000Z");
  assert.equal(parseSapDate("30/12/2026").toISOString(), "2026-12-30T00:00:00.000Z");
  assert.equal(parseSapDate("30.12.2026", "07:15").toISOString(), "2026-12-30T07:15:00.000Z");
});
test("invalid dates rejected", () => {
  assert.equal(parseSapDate("00000000"), null);
  assert.equal(parseSapDate("31.02.2026"), null);
  assert.equal(parseSapDate("not a date"), null);
  assert.equal(parseSapDate(""), null);
  assert.equal(parseSapDate(undefined), null);
});
