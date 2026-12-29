import type { Finding, Report, ReportDiff } from "./types.js";

/** Diff two reports by finding fingerprint. OK/UNKNOWN findings are not
 * counted as issues; a fingerprint moving into or out of issue state is
 * new/resolved, a severity move while remaining an issue is "changed". */
const isIssue = (f: Finding): boolean => !["ok", "unknown"].includes(f.severity);

export function diffReports(previous: Report, current: Report): ReportDiff {
  const prev = new Map(previous.findings.filter(isIssue).map((f) => [f.fingerprint, f]));
  const curr = new Map(current.findings.filter(isIssue).map((f) => [f.fingerprint, f]));
  const newFindings = [...curr.values()].filter((f) => !prev.has(f.fingerprint));
  const resolvedFindings = [...prev.values()].filter((f) => !curr.has(f.fingerprint));
  const changedFindings: ReportDiff["changedFindings"] = [];
  for (const [fp, f] of curr) {
    const before = prev.get(fp);
    if (before && before.severity !== f.severity) {
      changedFindings.push({ fingerprint: fp, title: f.title, from: before.severity, to: f.severity });
    }
  }
  return { newFindings, resolvedFindings, changedFindings };
}
