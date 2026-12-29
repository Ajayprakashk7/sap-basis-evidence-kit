import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, mergeConfig, SCHEMAS } from "../dist/index.js";

const REF = new Date("2026-12-30T00:00:00Z");
function inputsWith(id, rows) {
  const map = new Map();
  for (const s of SCHEMAS) {
    map.set(s.id, { id: s.id, fileName: null, present: false, rows: [], warnings: [], errors: [], sha256: null });
  }
  if (id) map.set(id, { id, fileName: `${id}.csv`, present: true, rows, warnings: [], errors: [], sha256: "x" });
  return map;
}
function severityOf(id, rows, cfg = mergeConfig(), meta = {}) {
  const report = buildReport(inputsWith(id, rows), { collectedAt: "2026-12-30", ...meta }, cfg, REF);
  return report.findings.filter((f) => f.checkId === id);
}
const dumps = (n, ex = "TIME_OUT") => Array.from({ length: n }, () => ({ date: "30.12.2026", exception: ex, program: "Z1" }));

test("missing exports are UNKNOWN, never OK; verdict INCOMPLETE", () => {
  const report = buildReport(inputsWith(null), {}, mergeConfig(), REF);
  assert.equal(report.verdict, "INCOMPLETE");
  assert.equal(report.counts.unknown, SCHEMAS.length);
  assert.equal(report.counts.ok, 0);
});
test("dump thresholds at boundaries", () => {
  assert.equal(severityOf("dumps", [])[0].severity, "ok");
  assert.equal(severityOf("dumps", dumps(1, "A"))[0].severity, "medium");
  assert.equal(severityOf("dumps", dumps(9, "A"))[0].severity, "medium");
  assert.equal(severityOf("dumps", dumps(10, "A"))[0].severity, "high");
  assert.equal(severityOf("dumps", dumps(20))[0].severity, "critical"); // same exception
  assert.equal(severityOf("dumps", dumps(50, "A"))[0].severity, "critical");
});
test("cancelled critical-pattern job is critical even alone", () => {
  const f = severityOf("jobs", [{ jobName: "Z_PAYROLL_RUN", status: "Cancelled" }]);
  assert.equal(f[0].severity, "critical");
  assert.equal(severityOf("jobs", [{ jobName: "Z_X", status: "Cancelled" }])[0].severity, "medium");
  assert.equal(severityOf("jobs", [{ jobName: "Z_X", status: "Finished" }])[0].severity, "ok");
});
test("update errors high at 1, critical at 10", () => {
  const rows = (n) => Array.from({ length: n }, () => ({ date: "30.12.2026", status: "Error" }));
  assert.equal(severityOf("updates", rows(1))[0].severity, "high");
  assert.equal(severityOf("updates", rows(10))[0].severity, "critical");
});
test("lock age thresholds", () => {
  assert.equal(severityOf("locks", [{ date: "20261229", time: "180000", user: "U" }])[0].severity, "medium"); // 6h
  assert.equal(severityOf("locks", [{ date: "20261228", time: "000000", user: "U" }])[0].severity, "high"); // 48h
  assert.equal(severityOf("locks", [])[0].severity, "ok");
});
test("transport return codes per request", () => {
  const f = severityOf("transports", [
    { transport: "A1", returnCode: "0" }, { transport: "A2", returnCode: "4" }, { transport: "A3", returnCode: "8" },
  ]);
  assert.deepEqual(f.map((x) => x.severity).sort(), ["critical", "medium"]);
  assert.equal(severityOf("transports", [{ transport: "A1", returnCode: "0" }])[0].severity, "ok");
});
test("certificate expiry boundaries", () => {
  const cert = (validTo) => severityOf("certificates", [{ name: "C", validTo }])[0].severity;
  assert.equal(cert("01.12.2026"), "critical"); // expired
  assert.equal(cert("06.01.2027"), "critical"); // 7d
  assert.equal(cert("29.01.2027"), "high"); // 30d
  assert.equal(cert("30.03.2027"), "medium"); // 90d
  assert.equal(cert("31.03.2027"), "ok"); // 91d -> only ok finding
  assert.equal(cert("garbage"), "unknown");
});
test("backup age: full and log thresholds, missing full is unknown", () => {
  const f = severityOf("hanaBackup", [
    { type: "Full data backup", lastSuccessful: "2026-12-28T18:00:00" },
    { type: "Log backup", lastSuccessful: "2026-12-29T23:30:00" },
  ]);
  assert.equal(f.find((x) => x.fingerprint.includes("Full")).severity, "high"); // 30h
  assert.equal(f.find((x) => x.fingerprint.includes("Log")).severity, "ok");
  const onlyLog = severityOf("hanaBackup", [{ type: "Log backup", lastSuccessful: "2026-12-29T23:30:00" }]);
  assert.ok(onlyLog.some((x) => x.severity === "unknown"));
});
test("work process and spool percentages", () => {
  assert.equal(severityOf("workProcesses", [{ type: "DIA", total: "20", busy: "18" }])[0].severity, "critical"); // 90%
  assert.equal(severityOf("workProcesses", [{ type: "DIA", total: "20", busy: "16" }])[0].severity, "high"); // 80%
  assert.equal(severityOf("spool", [{ used: "96000", total: "100000" }])[0].severity, "critical");
  assert.equal(severityOf("spool", [{ used: "1000", total: "100000", oldestDays: "45" }])[0].severity, "medium");
});
test("rfc and mail counts and age", () => {
  assert.equal(severityOf("rfc", [{ queue: "Q", status: "SYSFAIL", count: "150" }])[0].severity, "high");
  assert.equal(severityOf("rfc", [{ queue: "Q", status: "SYSFAIL", count: "1", oldestDate: "20261220" }])[0].severity, "high");
  assert.equal(severityOf("mail", [{ status: "Error", count: "60" }])[0].severity, "high");
  assert.equal(severityOf("mail", [{ status: "Sent", count: "60" }])[0].severity, "ok");
});
test("open production client critical; modifiable production high", () => {
  assert.equal(severityOf("clients", [{ client: "100", role: "P", changesAllowed: "Yes" }])[0].severity, "critical");
  assert.equal(severityOf("clients", [{ client: "100", role: "P", changesAllowed: "No" }])[0].severity, "ok");
  assert.equal(severityOf("systemChange", [{ component: "Global", setting: "Modifiable" }])[0].severity, "high");
  assert.equal(severityOf("systemChange", [{ component: "Global", setting: "Not modifiable" }])[0].severity, "ok");
  const dev = mergeConfig({ environment: "non-production" });
  assert.equal(severityOf("systemChange", [{ component: "Global", setting: "Modifiable" }], dev)[0].severity, "low");
});
test("hana alert severity mapping", () => {
  assert.equal(severityOf("hanaAlerts", [{ alert: "A", severity: "Critical" }])[0].severity, "critical");
  assert.equal(severityOf("hanaAlerts", [])[0].severity, "ok");
});
test("config overrides change thresholds; bad config rejected", () => {
  const cfg = mergeConfig({ thresholds: { dumps: { high: 3 } } });
  assert.equal(severityOf("dumps", dumps(3, "A"), cfg)[0].severity, "high");
  assert.throws(() => mergeConfig({ thresholds: { dumps: { nope: 1 } } }), /Unknown config key/);
  assert.throws(() => mergeConfig({ environment: "prod" }), /environment/);
  assert.throws(() => mergeConfig({ thresholds: { dumps: { high: "3" } } }), /must be a number/);
});
test("findings sorted worst-first with transaction and rationale", () => {
  const report = buildReport(inputsWith("transports", [{ transport: "A3", returnCode: "8" }]),
    { collectedAt: "2026-12-30" }, mergeConfig(), REF);
  assert.equal(report.findings[0].severity, "critical");
  assert.equal(report.findings[0].verifyTransaction, "STMS");
  assert.ok(report.findings[0].rationale.length > 20);
  assert.equal(report.verdict, "FAIL");
});

test("certificate recovery keeps the original subject", () => {
  const status = date => severityOf("certificates", [{name:"demo",validTo:date}])[0];
  assert.equal(status("31.03.2027").fingerprint,status("06.01.2027").fingerprint);
  assert.equal(severityOf("certificates",[])[0].severity, "unknown");
});
