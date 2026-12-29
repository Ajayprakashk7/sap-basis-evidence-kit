import { createHash } from "node:crypto";
import { validateMeta } from "./loader.js";
import { runChecks } from "./checks.js";
import { parseSapDate } from "./dates.js";
import { SCHEMAS } from "./schemas.js";
import type { Config, ExportInput, Meta, Report, Severity } from "./types.js";

export const VERSION = "2.0.0";

export function buildReport(
  inputs: Map<string, ExportInput>, meta: Meta, cfg: Config, now = new Date(),
): Report {
  meta = validateMeta(meta);
  const reference = cfg.referenceDate ? parseSapDate(cfg.referenceDate) :
    meta.collectedAt ? parseSapDate(meta.collectedAt) : now;
  if (!reference || Number.isNaN(reference.getTime())) throw new Error("Invalid reference date.");
  // A disagreement is conservatively treated as production.
  const effectiveCfg: Config = { ...cfg,
    environment: cfg.environment === "production" || meta.environment === "production" ? "production" : "non-production" };
  meta = { ...meta, environment: effectiveCfg.environment };
  const { referenceDate: _date, ...policy } = effectiveCfg;
  const comparisonId = meta.system && meta.scope ? createHash("sha256").update(JSON.stringify({
    schemaVersion: 2, version: VERSION, system: meta.system, client: meta.client ?? "", scope: meta.scope,
    environment: meta.environment, policy,
  })).digest("hex") : null;
  const findings = runChecks(inputs, effectiveCfg, meta, reference);
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, ok: 0, unknown: 0 };
  for (const f of findings) counts[f.severity]++;
  const verdict: Report["verdict"] =
    counts.critical > 0 || counts.high > 0 ? "FAIL"
    : counts.unknown > 0 ? "INCOMPLETE"
    : counts.medium > 0 || counts.low > 0 ? "WARN" : "PASS";
  return {
    schemaVersion: 2, comparisonId,
    tool: { name: "sap-basis-evidence-kit", version: VERSION },
    generatedAt: now.toISOString(),
    referenceDate: reference.toISOString(),
    meta, anonymised: false, verdict, counts, findings,
    inputs: SCHEMAS.map((s) => {
      const input = inputs.get(s.id) ?? {id: s.id, fileName: null, present: false, rows: [], warnings: [], errors: [], sha256: null};
      const { rows, ...rest } = input;
      return { ...rest, rowCount: rows.length };
    }),
  };
}

const ICON: Record<Severity, string> = {
  critical: "🔴", high: "🟠", medium: "🟡", low: "🔵", ok: "🟢", unknown: "⚪",
};
const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const mdPlain = (s: string): string => esc(s).replace(/[\\`*_[\]()!#{}+\-]/g, "\\$&").replace(/[\r\n]/g, " ");
const mdCell = (s: string): string => mdPlain(s).replace(/\|/g, "\\|");

export function renderMarkdown(report: Report): string {
  const lines: string[] = [];
  lines.push(`# SAP BASIS Evidence Report — ${mdPlain(report.meta.system ?? "system")}${report.meta.client ? ` client ${mdPlain(report.meta.client)}` : ""}`);
  lines.push("");
  lines.push(`**Verdict: ${report.verdict}** · Reference date: ${report.referenceDate.slice(0, 10)} · Generated: ${report.generatedAt}` +
    `${report.anonymised ? " · **Pseudonymised summary (private details withheld)**" : ""}`);
  lines.push("");
  lines.push(`| Critical | High | Medium | Low | OK | Unknown |`);
  lines.push(`|---|---|---|---|---|---|`);
  lines.push(`| ${report.counts.critical} | ${report.counts.high} | ${report.counts.medium} | ${report.counts.low} | ${report.counts.ok} | ${report.counts.unknown} |`);
  lines.push("");
  if (report.diff) {
    lines.push(`## Changes since previous report`);
    lines.push(`- New findings: ${report.diff.newFindings.length}`);
    lines.push(`- Resolved findings: ${report.diff.resolvedFindings.length}`);
    lines.push(`- Unassessed prior findings: ${report.diff.unassessedFindings.length}`);
    lines.push(`- Severity changes: ${report.diff.changedFindings.length}`);
    for (const f of report.diff.newFindings) lines.push(`  - NEW ${ICON[f.severity]} ${mdPlain(f.title)}: ${mdPlain(f.summary)}`);
    for (const f of report.diff.resolvedFindings) lines.push(`  - RESOLVED ${mdPlain(f.title)}: ${mdPlain(f.summary)}`);
    for (const f of report.diff.unassessedFindings) lines.push(`  - UNASSESSED ${mdPlain(f.title)}`);
    for (const c of report.diff.changedFindings) lines.push(`  - CHANGED ${mdPlain(c.title)}: ${c.from} → ${c.to}`);
    lines.push("");
  }
  lines.push(`## Findings (worst first)`);
  lines.push("");
  lines.push(`| Severity | Check | Summary | Verify in |`);
  lines.push(`|---|---|---|---|`);
  for (const f of report.findings) {
    lines.push(`| ${ICON[f.severity]} ${f.severity} | ${mdCell(f.title)} | ${mdCell(f.summary)} | ${f.verifyTransaction} |`);
  }
  lines.push("");
  lines.push(`## Evidence per check`);
  for (const f of report.findings) {
    lines.push("");
    lines.push(`### ${ICON[f.severity]} ${mdPlain(f.title)} — ${f.severity}`);
    lines.push(`- **Summary:** ${mdPlain(f.summary)}`);
    lines.push(`- **Why it matters:** ${mdPlain(f.rationale)}`);
    lines.push(`- **Verify/fix:** ${mdPlain(f.verifyTransaction)} — ${mdPlain(f.fix)}`);
    if (f.evidence.length) {
      lines.push(`- **Evidence:**`);
      for (const e of f.evidence) lines.push(`  - ${mdPlain(e)}`);
    }
  }
  lines.push("");
  lines.push(`## Appendix: inputs`);
  lines.push("");
  lines.push(`| Export | File | Rows | SHA-256 | Warnings/errors |`);
  lines.push(`|---|---|---|---|---|`);
  for (const input of report.inputs) {
    const notes = [...input.errors, ...input.warnings].join("; ") || "—";
    lines.push(`| ${input.id} | ${mdCell(input.fileName ?? "MISSING")} | ${input.rowCount} | ${input.sha256 ? input.sha256.slice(0, 12) + "…" : "—"} | ${mdCell(notes)} |`);
  }
  lines.push("");
  lines.push(`_Generated offline by sap-basis-evidence-kit v${report.tool.version} from standard exports. ` +
    `A missing export is reported UNKNOWN, never OK. Verify every finding in the named transaction before acting._`);
  return lines.join("\n") + "\n";
}

export function renderHtml(report: Report): string {
  const tiles = (["critical", "high", "medium", "low", "ok", "unknown"] as Severity[])
    .map((s) => `<div class="tile ${s}"><div class="n">${report.counts[s]}</div><div>${ICON[s]} ${s}</div></div>`).join("");
  const rows = report.findings.map((f) =>
    `<tr class="${f.severity}"><td>${ICON[f.severity]} ${f.severity}</td><td>${esc(f.title)}</td><td>${esc(f.summary)}</td><td>${esc(f.verifyTransaction)}</td></tr>`).join("\n");
  const details = report.findings.map((f) => `
    <details class="${f.severity}"><summary>${ICON[f.severity]} ${esc(f.title)} — ${f.severity}</summary>
    <p><strong>Summary:</strong> ${esc(f.summary)}</p>
    <p><strong>Why it matters:</strong> ${esc(f.rationale)}</p>
    <p><strong>Verify/fix:</strong> ${esc(f.verifyTransaction)} — ${esc(f.fix)}</p>
    ${f.evidence.length ? `<ul>${f.evidence.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}
    </details>`).join("\n");
  const inputs = report.inputs.map((i) =>
    `<tr><td>${esc(i.id)}</td><td>${esc(i.fileName ?? "MISSING")}</td><td>${i.rowCount}</td><td><code>${i.sha256 ? esc(i.sha256.slice(0, 12)) + "…" : "—"}</code></td><td>${esc([...i.errors, ...i.warnings].join("; ") || "—")}</td></tr>`).join("\n");
  const diff = report.diff ? `<h2>Changes since previous report</h2>
    <p>New: ${report.diff.newFindings.length} · Resolved: ${report.diff.resolvedFindings.length} · Unassessed: ${report.diff.unassessedFindings.length} · Changed: ${report.diff.changedFindings.length}</p>
    <ul>${report.diff.newFindings.map((f) => `<li>NEW ${ICON[f.severity]} ${esc(f.title)}: ${esc(f.summary)}</li>`).join("")}
    ${report.diff.resolvedFindings.map((f) => `<li>RESOLVED ${esc(f.title)}: ${esc(f.summary)}</li>`).join("")}
    ${report.diff.unassessedFindings.map((f) => `<li>UNASSESSED ${esc(f.title)}</li>`).join("")}
    ${report.diff.changedFindings.map((c) => `<li>CHANGED ${esc(c.title)}: ${esc(c.from)} → ${esc(c.to)}</li>`).join("")}</ul>` : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>SAP BASIS Evidence Report — ${esc(report.meta.system ?? "system")}</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;color:#1a1a2e;background:#fafafa}
h1{font-size:1.5rem}.verdict{font-size:1.25rem;font-weight:700;padding:.75rem 1rem;border-radius:.5rem;background:#e8eaf6}
.tiles{display:flex;gap:.5rem;flex-wrap:wrap;margin:1rem 0}.tile{flex:1;min-width:110px;text-align:center;padding:.75rem;border-radius:.5rem;background:#fff;border:1px solid #ddd}
.tile .n{font-size:1.75rem;font-weight:700}.tile.critical{border-top:4px solid #c62828}.tile.high{border-top:4px solid #ef6c00}
.tile.medium{border-top:4px solid #f9a825}.tile.low{border-top:4px solid #1565c0}.tile.ok{border-top:4px solid #2e7d32}.tile.unknown{border-top:4px solid #9e9e9e}
table{width:100%;border-collapse:collapse;background:#fff}th,td{border:1px solid #ddd;padding:.45rem .6rem;text-align:left;vertical-align:top}
details{background:#fff;border:1px solid #ddd;border-radius:.5rem;padding:.6rem 1rem;margin:.5rem 0}summary{cursor:pointer;font-weight:600}
footer{color:#555;font-size:.85rem;margin-top:2rem}
</style></head><body>
<h1>SAP BASIS Evidence Report — ${esc(report.meta.system ?? "system")}${report.meta.client ? ` client ${esc(report.meta.client)}` : ""}</h1>
<div class="verdict">Verdict: ${report.verdict}${report.anonymised ? " · Pseudonymised summary (private details withheld)" : ""}</div>
<p>Reference date: ${report.referenceDate.slice(0, 10)} · Generated: ${esc(report.generatedAt)}</p>
<div class="tiles">${tiles}</div>
${diff}
<h2>Findings (worst first)</h2>
<table><thead><tr><th>Severity</th><th>Check</th><th>Summary</th><th>Verify in</th></tr></thead><tbody>
${rows}
</tbody></table>
<h2>Evidence per check</h2>
${details}
<h2>Appendix: inputs</h2>
<table><thead><tr><th>Export</th><th>File</th><th>Rows</th><th>SHA-256</th><th>Warnings/errors</th></tr></thead><tbody>
${inputs}
</tbody></table>
<footer>Generated offline by sap-basis-evidence-kit v${report.tool.version} from standard exports. A missing export is reported UNKNOWN, never OK. Verify every finding in the named transaction before acting.</footer>
</body></html>
`.replace(/^[ \t]+$/gm, "");
}
