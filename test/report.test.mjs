import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  loadExports, buildReport, mergeConfig, renderMarkdown, renderHtml,
  anonymiseReport, collectSensitiveValues, diffReports,
} from "../dist/index.js";

const SAMPLE = new URL("../examples/sample-exports", import.meta.url).pathname;

test("sample exports load and produce FAIL with all checks evidenced", () => {
  const { meta, inputs } = loadExports(SAMPLE);
  const report = buildReport(inputs, meta, mergeConfig());
  assert.equal(report.verdict, "FAIL");
  assert.equal(report.counts.unknown, 0);
  assert.ok(report.counts.critical >= 2);
  const md = renderMarkdown(report);
  assert.match(md, /Verdict: FAIL/);
  assert.match(md, /Appendix: inputs/);
  const html = renderHtml(report);
  assert.match(html, /<!DOCTYPE html>/);
  assert.ok(!html.includes("http://") && !html.includes("https://cdn"), "self-contained, no CDN");
});

test("anonymiser is stable, removes identifiers, keeps numbers intact", () => {
  const { meta, inputs } = loadExports(SAMPLE);
  const report = buildReport(inputs, meta, mergeConfig());
  const map1 = collectSensitiveValues(inputs, meta);
  const map2 = collectSensitiveValues(inputs, meta);
  assert.deepEqual(map1, map2);
  const anon = anonymiseReport(report, map1);
  const text = JSON.stringify(anon);
  for (const leaked of ["sapprd01", "USER-A", "basis-consultant", "billing-alerts@example.invalid"]) {
    assert.ok(!text.includes(leaked), `leaked ${leaked}`);
  }
  assert.match(text, /SID-1/);
  assert.match(text, /client-001/);
  assert.ok(text.includes("100000"), "spool total 100000 must not be mangled by client 100");
  assert.equal(anon.anonymised, true);
});

test("diff: new, unverified, changed", () => {
  const { meta, inputs } = loadExports(SAMPLE);
  const before = buildReport(inputs, meta, mergeConfig());
  const after = JSON.parse(JSON.stringify(before));
  after.findings = after.findings.filter((f) => !f.fingerprint.startsWith("transports:DEVK900123"));
  after.findings.push({ ...after.findings[0], fingerprint: "dumps:new", severity: "medium", title: "Short dumps" });
  const cert = after.findings.find((f) => f.checkId === "certificates");
  cert.severity = "critical";
  const diff = diffReports(before, after);
  assert.equal(diff.newFindings.length, 1);
  assert.equal(diff.resolvedFindings.length, 0);
  assert.equal(diff.unverifiedFindings.length, 1);
  assert.equal(diff.changedFindings.length, 1);
  assert.equal(diff.changedFindings[0].from, "high");
});

test("loader: aliases, JSON exports, helpful missing-column error", () => {
  const dir = mkdtempSync(join(tmpdir(), "sap-ev-"));
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ system: "QAS", collectedAt: "2026-12-30" }));
  writeFileSync(join(dir, "dumps.json"), JSON.stringify([{ "Dump Date": "30.12.2026", "Runtime Error": "TIME_OUT" }]));
  writeFileSync(join(dir, "jobs.csv"), "jobName;wrongColumn\nZ_X;Cancelled\n");
  const { inputs } = loadExports(dir);
  assert.equal(inputs.get("dumps").rows[0].exception, "TIME_OUT");
  const jobs = inputs.get("jobs");
  assert.ok(jobs.errors[0].includes('Missing required column "status"'));
  assert.ok(jobs.warnings[0].includes("Unknown column"));
  const report = buildReport(inputs, { collectedAt: "2026-12-30" }, mergeConfig());
  assert.equal(report.findings.find((f) => f.checkId === "jobs").severity, "unknown");
});

test("CLI: exit codes, formats, init, schemas, previous diff", () => {
  const cli = new URL("../dist/cli.js", import.meta.url).pathname;
  const out = mkdtempSync(join(tmpdir(), "sap-ev-out-"));
  let code = 0;
  try {
    execFileSync("node", [cli, "check", SAMPLE, "--out", out], { stdio: "pipe" });
  } catch (e) { code = e.status; }
  assert.equal(code, 2, "FAIL sample must exit 2 with default --fail-on high");
  for (const ext of ["md", "html", "json"]) assert.ok(existsSync(join(out, `evidence-report.${ext}`)));
  const prev = join(out, "evidence-report.json");
  const stdout = execFileSync("node",
    [cli, "check", SAMPLE, "--out", out, "--previous", prev, "--fail-on", "never"], { encoding: "utf8" });
  assert.match(stdout, /Diff: 0 new, 0 resolved, 0 changed/);
  const initDir = join(out, "templates");
  execFileSync("node", [cli, "init", initDir], { stdio: "pipe" });
  assert.ok(existsSync(join(initDir, "dumps.csv")) && existsSync(join(initDir, "meta.json")));
  const schemas = execFileSync("node", [cli, "schemas"], { encoding: "utf8" });
  assert.match(schemas, /ST22/);
  assert.match(schemas, /STRUST/);
});

test("require positive evidence to resolve a prior issue", () => {
  const row = severity => ({severity, fingerprint: "certificates:demo"});
  const report = (...states) => ({findings: states.map(row)});
  for (const states of [[], ["unknown"], ["unknown","ok"]]) {
    const diff = diffReports(report("critical"), report(...states));
    assert.equal(diff.resolvedFindings.length, 0);
    assert.equal(diff.unverifiedFindings.length, 1);
  }
  assert.equal(diffReports(report("critical"), report("ok")).resolvedFindings.length, 1);
});
