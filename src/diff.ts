import type { Finding, Report, ReportDiff } from "./types.js";

/** Only explicit healthy observations resolve a previous issue. */
const isIssue = (f: Finding): boolean => !["ok", "unknown"].includes(f.severity);

export function diffReports(previous: Report, current: Report): ReportDiff {
  const prev = new Map(previous.findings.filter(isIssue).map((f) => [f.fingerprint, f]));
  const curr = new Map(current.findings.filter(isIssue).map((f) => [f.fingerprint, f]));
  const newFindings = [...curr.values()].filter((f) => !prev.has(f.fingerprint));
  const healthy = new Set(current.findings.filter(f => f.severity === "ok").map(f => f.fingerprint));
  const unknown = new Set(current.findings.filter(f => f.severity === "unknown").map(f => f.fingerprint));
  const resolvedFindings: Finding[] = [];
  const unverifiedFindings: Finding[] = [];
  for (const [key, finding] of prev) {
    if (curr.has(key)) continue;
    if (healthy.has(key) && !unknown.has(key)) resolvedFindings.push(finding);
    else unverifiedFindings.push(finding);
  }
  const changedFindings: ReportDiff["changedFindings"] = [];
  for (const [fp, f] of curr) {
    const before = prev.get(fp);
    if (before && before.severity !== f.severity) {
      changedFindings.push({ fingerprint: fp, title: f.title, from: before.severity, to: f.severity });
    }
  }
  return { unverifiedFindings, newFindings, resolvedFindings, changedFindings };
}
