import type { Finding, Report, ReportDiff, Severity } from "./types.js";
import { SEVERITY_RANK } from "./types.js";
import { SCHEMA_BY_ID } from "./schemas.js";
import { safeDiff } from "./anonymise.js";

/** Reject legacy or untrusted malformed prior reports. This is schema
 * validation, not authenticity/signature verification. */
export function validateReport(value: unknown): Report {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid previous report.");
  const r = value as Record<string, unknown>;
  if (r.schemaVersion !== 2 || typeof r.anonymised !== "boolean" ||
      !(r.comparisonId === null || typeof r.comparisonId === "string" && /^[a-f0-9]{64}$/.test(r.comparisonId)) ||
      !Array.isArray(r.findings) || r.findings.length > 100_000) throw new Error("Incompatible or invalid report schema.");
  const severity = (s: unknown): s is Severity => typeof s === "string" && Object.hasOwn(SEVERITY_RANK, s);
  const text = (s: unknown): s is string => typeof s === "string" && s.length <= 128 * 1024;
  const tool = r.tool as Record<string, unknown> | undefined;
  const counts = r.counts as Record<string, unknown> | undefined;
  const iso = (v: unknown): boolean => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v));
  if (!tool || tool.name !== "sap-basis-evidence-kit" || tool.version !== "2.0.0" ||
      !counts || Object.keys(counts).length !== Object.keys(SEVERITY_RANK).length ||
      Object.keys(SEVERITY_RANK).some((k) => !Number.isSafeInteger(counts[k]) || (counts[k] as number) < 0) ||
      !["PASS", "WARN", "FAIL", "INCOMPLETE"].includes(r.verdict as string) ||
      !iso(r.generatedAt) || !iso(r.referenceDate) || !r.meta || typeof r.meta !== "object" ||
      !Array.isArray(r.inputs) || r.inputs.length !== SCHEMA_BY_ID.size) throw new Error("Invalid report metadata.");

  for (const f of r.findings) {
    if (!f || typeof f !== "object" || typeof f.checkId !== "string" || !SCHEMA_BY_ID.has(f.checkId) ||
        !severity(f.severity) || !Number.isSafeInteger(f.count) || f.count < 0 ||
        !text(f.fingerprint) || !f.fingerprint.startsWith(f.checkId + ":") ||
        !["title", "summary", "rationale", "fix", "verifyTransaction"].every((k) => text(f[k])) ||
        !Array.isArray(f.evidence) || f.evidence.length > 100_000 || !f.evidence.every(text)) throw new Error("Invalid report finding.");
    if (r.anonymised && r.comparisonId && !/^[A-Za-z]+:[a-f0-9]{64}$/.test(f.fingerprint))
      throw new Error("Invalid pseudonymised report identity.");
  }
  return r as unknown as Report;
}
const isIssue = (f: Finding): boolean => !["ok", "unknown"].includes(f.severity);
function worstIssues(report: Report): Map<string, Finding> {
  const result = new Map<string, Finding>();
  for (const finding of report.findings.filter(isIssue)) {
    const prior = result.get(finding.fingerprint);
    if (!prior || SEVERITY_RANK[finding.severity] > SEVERITY_RANK[prior.severity]) result.set(finding.fingerprint, finding);
  }
  return result;
}
/** Previous/current must have the same verified scope key and policy. A
 * missing or incomplete current check cannot resolve an old finding. */
export function diffReports(previous: Report, current: Report): ReportDiff {
  validateReport(previous); validateReport(current);
  if (previous.anonymised !== current.anonymised || !previous.comparisonId ||
      previous.comparisonId !== current.comparisonId) throw new Error("Reports are not comparable (scope, privacy mode or policy differs).");
  const prev = worstIssues(previous), curr = worstIssues(current);
  const currentChecks = new Set(current.findings.map((f) => f.checkId));
  const incomplete = new Set(current.findings.filter((f) => f.severity === "unknown").map((f) => f.checkId));
  const newFindings = [...curr.values()].filter((f) => !prev.has(f.fingerprint));
  const resolvedFindings: Finding[] = [], unassessedFindings: Finding[] = [];
  for (const f of prev.values()) if (!curr.has(f.fingerprint)) {
    (currentChecks.has(f.checkId) && !incomplete.has(f.checkId) ? resolvedFindings : unassessedFindings).push(f);
  }
  const changedFindings: ReportDiff["changedFindings"] = [];
  for (const [fp, f] of curr) {
    const before = prev.get(fp);
    if (before && before.severity !== f.severity) {
      changedFindings.push({ fingerprint: fp, title: SCHEMA_BY_ID.get(f.checkId)!.title, from: before.severity, to: f.severity });
    }
  }
  const diff = { newFindings, resolvedFindings, unassessedFindings, changedFindings };
  return current.anonymised ? safeDiff(diff) : diff;
}
