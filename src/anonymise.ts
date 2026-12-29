import { createHmac } from "node:crypto";
import { SEVERITY_RANK, type ExportInput, type Finding, type Report, type ReportDiff } from "./types.js";
import { SCHEMA_BY_ID } from "./schemas.js";

/** Legacy identifier helper, for local examination only. Not a privacy proof. */
export interface PseudonymMap { [original: string]: string }
export function collectSensitiveValues(inputs: Map<string, ExportInput>, meta: Record<string, unknown>): PseudonymMap {
  const fields = ["system", "hostname", "host", "server", "user", "collectedBy", "client", "recipient"];
  const values = new Set<string>();
  const collect = (row: Record<string, unknown>) => {
    for (const f of fields) if (typeof row[f] === "string" && row[f].trim()) values.add(row[f].trim());
  };
  collect(meta);
  for (const input of inputs.values()) for (const row of input.rows) collect(row);
  return Object.fromEntries([...values].sort().map((v, i) => [v, `identifier-${i + 1}`]));
}
/** Legacy best-effort text substitution, never use as a sharing boundary. */
export function anonymiseText(text: string, map: PseudonymMap): string {
  return Object.entries(map).sort((a, b) => b[0].length - a[0].length)
    .reduce((out, [original, replacement]) => out.split(original).join(replacement), text);
}

const keyed = (key: Buffer, value: string) => createHmac("sha256", key).update(value).digest("hex");
export function safeFinding(f: Finding): Finding {
  const schema = SCHEMA_BY_ID.get(f.checkId)!;
  return {
    checkId: schema.id, title: schema.title, severity: f.severity,
    summary: `${schema.title}: ${f.severity}; reported count ${f.count}. Private details withheld.`,
    fingerprint: f.fingerprint, count: f.count, evidence: [],
    rationale: "Result is based on the supplied normalized export. Raw identifiers and free text are withheld.",
    fix: "Review the private evidence locally and verify in the named transaction.",
    verifyTransaction: schema.transaction,
  };
}

/** Safe-by-construction share representation. Raw input text, IDs, hashes,
 * file names, free-text diagnostics and prior report details are excluded.
 * A 32-byte private key enables stable opaque fingerprints across the same
 * identified scope and policy. No key = not comparable. */
export function anonymiseReport(report: Report, _legacyMap: PseudonymMap = {}, key?: Buffer): Report {
  if (report.schemaVersion !== 2 || report.anonymised) throw new Error("Report is invalid or already pseudonymised.");
  const validDate = (s: string) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) && Number.isFinite(Date.parse(s));
  if (!validDate(report.generatedAt) || !validDate(report.referenceDate) ||
      !["PASS", "WARN", "FAIL", "INCOMPLETE"].includes(report.verdict) ||
      !report.findings.every((f) => SCHEMA_BY_ID.has(f.checkId) && Object.hasOwn(SEVERITY_RANK, f.severity) &&
        Number.isSafeInteger(f.count) && f.count >= 0 && typeof f.fingerprint === "string") ||
      !report.inputs.every((i) => SCHEMA_BY_ID.has(i.id) && typeof i.present === "boolean" &&
        Number.isSafeInteger(i.rowCount) && i.rowCount >= 0 && Array.isArray(i.warnings) && Array.isArray(i.errors)))
    throw new Error("Invalid report fields.");
  if (key && key.length !== 32) throw new Error("Scope key must be exactly 32 bytes.");
  if (report.diff) throw new Error("Compare shareable reports after pseudonymisation, not before.");
  return {
    schemaVersion: 2, tool: { name: "sap-basis-evidence-kit", version: "2.0.0" }, generatedAt: report.generatedAt, referenceDate: report.referenceDate,
    comparisonId: key && report.comparisonId ? keyed(key, "scope:" + report.comparisonId) : null,
    meta: ["production", "non-production"].includes(report.meta.environment ?? "") ? { environment: report.meta.environment } : {}, anonymised: true,
    verdict: report.verdict,
    counts: { critical: report.findings.filter(f => f.severity === "critical").length,
      high: report.findings.filter(f => f.severity === "high").length, medium: report.findings.filter(f => f.severity === "medium").length,
      low: report.findings.filter(f => f.severity === "low").length, ok: report.findings.filter(f => f.severity === "ok").length,
      unknown: report.findings.filter(f => f.severity === "unknown").length },
    findings: report.findings.map((f, idx) => safeFinding({
      ...f, fingerprint: key && report.comparisonId ? `${f.checkId}:${keyed(key, "event:" + report.comparisonId + ":" + f.fingerprint)}` : `${f.checkId}:redacted:${idx}`,
    })),
    inputs: report.inputs.map((i) => ({
      id: i.id, present: i.present, fileName: i.present ? "provided" : null, sha256: null, rowCount: i.rowCount,
      warnings: i.warnings.length ? ["Warnings present; private details withheld."] : [],
      errors: i.errors.length ? ["Validation problems present; private details withheld."] : [],
    })),
  };
}
export function safeDiff(diff: ReportDiff): ReportDiff {
  return {
    newFindings: diff.newFindings.map(safeFinding),
    resolvedFindings: diff.resolvedFindings.map(safeFinding),
    unassessedFindings: diff.unassessedFindings.map(safeFinding),
    changedFindings: diff.changedFindings.map((f) => ({ ...f })),
  };
}
