import { ageDays, ageHours, fmtDate, parseSapDate } from "./dates.js";
import { SCHEMA_BY_ID } from "./schemas.js";
import type { Config, ExportInput, Finding, Meta, Row, Severity } from "./types.js";
import { SEVERITY_RANK } from "./types.js";

interface Ctx { cfg: Config; meta: Meta; reference: Date }
type CheckFn = (input: ExportInput, ctx: Ctx) => Finding[];

const maxSev = (a: Severity, b: Severity): Severity => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b);
const num = (v: string | undefined): number => {
  const n = Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const truthy = (v: string | undefined): boolean => /^(yes|y|true|1|open|allowed|modifiable)$/i.test((v ?? "").trim());
const top = (rows: Row[], key: string, n = 5): Array<[string, number]> => {
  const counts = new Map<string, number>();
  for (const r of rows) { const k = r[key] || "(blank)"; counts.set(k, (counts.get(k) ?? 0) + 1); }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
};

function base(id: string, severity: Severity, summary: string, evidence: string[], count: number, rationale: string, fix: string, subject = "all"): Finding {
  const schema = SCHEMA_BY_ID.get(id)!;
  return {
    checkId: id, title: schema.title, severity, summary, evidence, count, rationale, fix,
    verifyTransaction: schema.transaction, fingerprint: `${id}:${subject}`,
  };
}

const dumps: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.dumps;
  const rows = input.rows;
  const byException = top(rows, "exception", 1);
  let sev: Severity = "ok";
  if (rows.length >= t.critical || (byException[0]?.[1] ?? 0) >= t.sameExceptionCritical) sev = "critical";
  else if (rows.length >= t.high) sev = "high";
  else if (rows.length >= t.medium) sev = "medium";
  const evidence = top(rows, "exception").map(([k, n]) => `${k}: ${n} dump(s)`);
  evidence.push(...top(rows, "program", 3).map(([k, n]) => `Program ${k}: ${n}`));
  return [base("dumps", sev,
    rows.length === 0 ? "No short dumps in export period." : `${rows.length} short dump(s); most frequent: ${byException[0]?.[0]} (${byException[0]?.[1]}).`,
    evidence, rows.length,
    "Repeated dumps indicate defects or resource exhaustion; a single recurring exception is a fixable root cause, not noise.",
    "Open the most frequent exception in ST22, read the error analysis, fix or raise to the application owner; re-export after the fix.")];
};

const jobs: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.jobs;
  const cancelled = input.rows.filter((r) => /cancel|abort|error/i.test(r.status));
  const patterns = cfg.criticalJobPatterns.map((p) => new RegExp(p, "i"));
  const criticalJobs = cancelled.filter((r) => patterns.some((p) => p.test(r.jobName)));
  let sev: Severity = "ok";
  if (cancelled.length >= t.critical || criticalJobs.length > 0) sev = criticalJobs.length > 0 ? "critical" : "high";
  if (cancelled.length >= t.critical) sev = "critical";
  else if (cancelled.length >= t.high) sev = maxSev(sev, "high");
  else if (cancelled.length >= t.medium) sev = maxSev(sev, "medium");
  const evidence = cancelled.slice(0, 10).map((r) => `${r.jobName} (${r.startDate ?? ""} ${r.startTime ?? ""}, user ${r.user || "?"})`.trim());
  if (criticalJobs.length) evidence.unshift(`Business-critical pattern matched: ${criticalJobs.map((r) => r.jobName).join(", ")}`);
  return [base("jobs", sev,
    cancelled.length === 0 ? "No cancelled background jobs." : `${cancelled.length} cancelled job(s)${criticalJobs.length ? `, ${criticalJobs.length} matching business-critical patterns` : ""}.`,
    evidence, cancelled.length,
    "Cancelled jobs silently stop business processes (billing, payroll, interfaces) until someone notices downstream.",
    "SM37 > cancelled job > Job log / spool; fix cause, restart or reschedule, confirm the next run finishes.")];
};

const updates: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.updates;
  const errors = input.rows.filter((r) => /error|fail|abort/i.test(r.status) || r.status.trim() === "");
  const sev: Severity = errors.length >= t.critical ? "critical" : errors.length >= t.high ? "high" : "ok";
  return [base("updates", sev,
    errors.length === 0 ? "No update errors." : `${errors.length} update error(s) — posted documents may be inconsistent.`,
    errors.slice(0, 10).map((r) => `${r.date} ${r.time ?? ""} user ${r.user || "?"} tcode ${r.transaction || "?"}`),
    errors.length,
    "Update terminations mean dialog steps succeeded but database updates did not; financial/logistics data can be inconsistent.",
    "SM13 > select error > analyse; coordinate repeat/delete with functional owner, never delete blindly in production.")];
};

const locks: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.locks;
  const aged = input.rows.map((r) => {
    const d = parseSapDate(r.date, r.time);
    return { r, hours: d ? ageHours(d, reference) : NaN };
  }).filter((x) => Number.isFinite(x.hours));
  const oldest = aged.sort((a, b) => b.hours - a.hours)[0];
  const old = aged.filter((x) => x.hours >= t.mediumAgeHours);
  const sev: Severity = !oldest ? "ok" : oldest.hours >= t.highAgeHours ? "high" : oldest.hours >= t.mediumAgeHours ? "medium" : input.rows.length ? "low" : "ok";
  return [base("locks", sev,
    input.rows.length === 0 ? "No enqueue locks." : `${input.rows.length} lock(s); oldest ${oldest ? Math.round(oldest.hours) + "h" : "age unknown"}; ${old.length} older than ${t.mediumAgeHours}h.`,
    aged.slice(0, 10).map((x) => `${x.r.user} on ${x.r.table || x.r.lockObject || "?"} — ${Math.round(x.hours)}h old`),
    input.rows.length,
    "Stale locks block other users and batch jobs; locks surviving overnight usually mean a dead session or forgotten transaction.",
    "SM12 > confirm with lock owner, then delete only confirmed stale locks; check SM50/SM66 for the owning session.")];
};

const transports: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.transports;
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const rc = num(r.returnCode);
    if (!Number.isFinite(rc)) continue;
    if (rc >= t.errorReturnCode) {
      findings.push(base("transports", "critical",
        `Transport ${r.transport} imported with return code ${rc} (error).`,
        [`${r.transport} RC=${rc} ${r.importDate ?? ""} ${r.description ?? ""}`.trim()], 1,
        "RC >= 8 means import steps failed; objects may be missing or inconsistent in the target system.",
        "STMS > import history > transport log; fix cause and re-import or forward the corrected request.", r.transport));
    } else if (rc >= t.warningReturnCode) {
      findings.push(base("transports", "medium",
        `Transport ${r.transport} imported with return code ${rc} (warning).`,
        [`${r.transport} RC=${rc} ${r.importDate ?? ""} ${r.description ?? ""}`.trim()], 1,
        "RC = 4 warnings are often harmless but must be read once and evidenced, not ignored by habit.",
        "STMS > transport log; confirm the warning is expected and record the decision.", r.transport));
    }
  }
  if (findings.length === 0) {
    findings.push(base("transports", "ok", `All ${input.rows.length} transport import(s) returned RC < ${t.warningReturnCode}.`,
      input.rows.slice(0, 5).map((r) => `${r.transport} RC=${r.returnCode}`), input.rows.length,
      "Clean return codes evidence a controlled import path.", "No action; keep exporting import history for audit."));
  }
  return findings;
};

const certificates: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.certificates;
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const validTo = parseSapDate(r.validTo);
    if (!validTo) {
      findings.push(base("certificates", "unknown", `Certificate ${r.name}: could not parse Valid To "${r.validTo}".`,
        [`${r.name} validTo=${r.validTo}`], 1,
        "An unparseable expiry cannot be evidenced as safe.", "STRUST > check the certificate manually and fix the export format.", r.name));
      continue;
    }
    const days = ageDays(validTo, reference) * -1;
    const sev: Severity = days < 0 || days <= t.criticalDays ? "critical" : days <= t.highDays ? "high" : days <= t.mediumDays ? "medium" : "ok";
    if (sev !== "ok") {
      findings.push(base("certificates", sev,
        days < 0 ? `Certificate ${r.name} EXPIRED ${Math.abs(Math.round(days))} day(s) ago (${fmtDate(validTo)}).`
          : `Certificate ${r.name} expires in ${Math.round(days)} day(s) (${fmtDate(validTo)}).`,
        [`${r.name} subject=${r.subject || "?"} issuer=${r.issuer || "?"} validTo=${fmtDate(validTo)}`], 1,
        "Expired certificates break SSO, interfaces and HTTPS integrations without warning at runtime.",
        "STRUST > renew/replace the certificate in its PSE, distribute to partners, restart affected ICM/services if required.", r.name));
    } else {
      findings.push(base("certificates", "ok", `Certificate ${r.name} valid through ${fmtDate(validTo)}.`,
        [`${r.name} validTo=${r.validTo}`], 1, "Expiry is beyond the alert window.",
        "Keep the expiry watch in the daily check.", r.name));
    }
  }
  if (!input.rows.length) {
    findings.push(base("certificates", "unknown", "No certificate evidence.", [], 0,
      "An empty export cannot verify expiry.", "Check STRUST and repeat the export."));
  }
  return findings;
};

const hanaAlerts: CheckFn = (input) => {
  const rank = (s: string): Severity =>
    /critical|high|error|red/i.test(s) ? "critical" : /medium|warning|yellow/i.test(s) ? "medium" : "low";
  const sev = input.rows.reduce<Severity>((acc, r) => maxSev(acc, rank(r.severity)), "ok");
  return [base("hanaAlerts", input.rows.length === 0 ? "ok" : sev,
    input.rows.length === 0 ? "No active HANA alerts." : `${input.rows.length} active HANA alert(s), worst severity ${sev}.`,
    input.rows.slice(0, 10).map((r) => `${r.alert} [${r.severity}] ${r.value ?? ""}`.trim()),
    input.rows.length,
    "HANA alerts flag memory, disk, replication and backup risks before they become outages.",
    "DBACOCKPIT > Alerts > follow the alert's recommended action; escalate critical alerts to the DBA immediately.")];
};

const hanaBackup: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.backup;
  const findings: Finding[] = [];
  let sawFull = false;
  for (const r of input.rows) {
    const when = parseSapDate(r.lastSuccessful);
    const isLog = /log/i.test(r.type);
    if (!isLog) sawFull = true;
    if (!when) {
      findings.push(base("hanaBackup", "unknown", `${r.type} backup: unparseable timestamp "${r.lastSuccessful}".`,
        [`${r.type} lastSuccessful=${r.lastSuccessful}`], 1,
        "Backup age that cannot be computed cannot be evidenced.", "DBACOCKPIT > Backup catalog; fix export format.", r.type));
      continue;
    }
    const hours = ageHours(when, reference);
    const high = isLog ? t.logHighHours : t.fullHighHours;
    const crit = isLog ? t.logCriticalHours : t.fullCriticalHours;
    const sev: Severity = hours >= crit ? "critical" : hours >= high ? "high" : "ok";
    findings.push(base("hanaBackup", sev,
      `Last successful ${r.type} ${Math.round(hours)}h ago (${r.lastSuccessful}).`,
      [`${r.type}: ${r.lastSuccessful} status=${r.status || "?"}`], 1,
      isLog ? "Stale log backups widen the data-loss window and can fill the log volume."
        : "A full/data backup older than the daily cycle means recovery point objectives are already breached.",
      "DBACOCKPIT > Backup > check schedule, destination space and last error; run/verify a backup now if overdue.", r.type));
  }
  if (!sawFull) {
    findings.push(base("hanaBackup", "unknown", "No full/data backup row in export — backup age cannot be evidenced.",
      input.rows.map((r) => `${r.type}: ${r.lastSuccessful}`), 0,
      "Missing evidence is not evidence of backups.", "Export the backup catalog including the last successful data backup.", "full"));
  }
  return findings;
};

const workProcesses: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.workProcesses;
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const total = num(r.total), busy = num(r.busy);
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(busy)) continue;
    const pct = Math.round((busy / total) * 100);
    const sev: Severity = pct >= t.criticalPercent ? "critical" : pct >= t.highPercent ? "high" : pct >= t.mediumPercent ? "medium" : "ok";
    findings.push(base("workProcesses", sev,
      `${r.type} work processes ${busy}/${total} busy (${pct}%).`,
      [`${r.type}: ${busy}/${total} = ${pct}%`], busy,
      "Saturated dialog/update work processes queue users and postings; 100% DIA means the system feels hung.",
      "SM50/SM66 > identify long-running sessions; check SM21 and ST03N before restarting anything.", r.type));
  }
  return findings.length ? findings : [base("workProcesses", "unknown", "No usable work-process rows (total/busy).", [], 0,
    "Utilisation cannot be evidenced from this export.", "Re-export SM50 summary with total and busy counts per type.")];
};

const spool: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.spool;
  const r = input.rows[0];
  if (!r) return [base("spool", "unknown", "Spool export has no rows.", [], 0,
    "Spool headroom cannot be evidenced.", "SP12 > export used/total spool numbers.")];
  const used = num(r.used), total = num(r.total), oldest = num(r.oldestDays);
  const pct = total > 0 ? Math.round((used / total) * 100) : NaN;
  let sev: Severity = !Number.isFinite(pct) ? "unknown"
    : pct >= t.criticalPercent ? "critical" : pct >= t.highPercent ? "high" : pct >= t.mediumPercent ? "medium" : "ok";
  if (Number.isFinite(oldest) && oldest >= t.oldestMediumDays) sev = maxSev(sev, "medium");
  return [base("spool", sev,
    `Spool numbers ${used}/${total} used (${Number.isFinite(pct) ? pct + "%" : "?"})${Number.isFinite(oldest) ? `; oldest request ${oldest} day(s)` : ""}.`,
    [`used=${r.used} total=${r.total} oldestDays=${r.oldestDays || "?"}`], used,
    "Exhausted spool numbers stop printing and background job spool output; ancient requests signal a dead printer/queue.",
    "SP01/SP12 > run spool reorganisation (RSPO0041) per retention policy; fix stuck output devices in SPAD.")];
};

const rfc: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.rfc;
  const errors = input.rows.filter((r) => /error|fail|stop|sysfail|cpic/i.test(r.status));
  const total = errors.reduce((sum, r) => sum + (Number.isFinite(num(r.count)) ? num(r.count) : 1), 0);
  const oldestDays = Math.max(0, ...errors.map((r) => {
    const d = parseSapDate(r.oldestDate);
    return d ? ageDays(d, reference) : 0;
  }));
  const sev: Severity = total >= t.highCount || oldestDays >= t.highAgeDays ? "high" : total >= t.mediumCount ? "medium" : "ok";
  return [base("rfc", sev,
    errors.length === 0 ? "No tRFC/qRFC queues in error." : `${errors.length} queue(s)/destination(s) in error, ${total} entr(ies), oldest ${Math.round(oldestDays)} day(s).`,
    errors.slice(0, 10).map((r) => `${r.queue} ${r.direction ?? ""} status=${r.status} count=${r.count || 1} oldest=${r.oldestDate || "?"}`),
    total,
    "Stuck queues silently stop IDocs and integrations; age matters more than count for business impact.",
    "SM58/SMQ1/SMQ2 > analyse error, fix destination/partner, then execute/retry queues in order.")];
};

const mail: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.mail;
  const failed = input.rows.filter((r) => /error|fail/i.test(r.status));
  const total = failed.reduce((sum, r) => sum + (Number.isFinite(num(r.count)) ? num(r.count) : 1), 0);
  const oldestDays = Math.max(0, ...failed.map((r) => {
    const d = parseSapDate(r.date);
    return d ? ageDays(d, reference) : 0;
  }));
  const sev: Severity = total >= t.highCount || oldestDays >= t.highAgeDays ? "high" : total >= t.mediumCount ? "medium" : "ok";
  return [base("mail", sev,
    failed.length === 0 ? "No failed outbound mail." : `${total} failed mail message(s), oldest ${Math.round(oldestDays)} day(s).`,
    failed.slice(0, 10).map((r) => `${r.date || "?"} count=${r.count || 1} recipient=${r.recipient || "?"}`),
    total,
    "Failed SOST mail means invoices, alerts and workflow notifications never left the system.",
    "SOST > select error > trace; fix SMTP node (SCOT) or recipient, then resend.")];
};

const clients: CheckFn = (input, { cfg }) => {
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const isProdRole = /^p$/i.test(r.role ?? "") || cfg.environment === "production";
    const open = truthy(r.changesAllowed);
    const sev: Severity = open && isProdRole ? "critical" : open ? "medium" : "ok";
    findings.push(base("clients", sev,
      `Client ${r.client} (role ${r.role || "?"}) changes ${open ? "ALLOWED" : "not allowed"}.`,
      [`client=${r.client} role=${r.role || "?"} changesAllowed=${r.changesAllowed} protection=${r.protectionLevel || "?"}`], 1,
      "An open production client allows direct changes that bypass transport control and audit.",
      "SCC4 > set production client to no changes/transports allowed; open only under approved change with re-close evidence.", r.client));
  }
  return findings.length ? findings : [base("clients", "unknown", "No client rows in export.", [], 0,
    "Client openness cannot be evidenced.", "SCC4 > export client list.")];
};

const systemChange: CheckFn = (input, { cfg }) => {
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const modifiable = truthy(r.setting) || /modifiable/i.test(r.setting) && !/not/i.test(r.setting);
    const sev: Severity = modifiable && cfg.environment === "production" ? "high" : modifiable ? "low" : "ok";
    findings.push(base("systemChange", sev,
      `Component ${r.component}: ${r.setting}.`,
      [`${r.component} = ${r.setting}`], 1,
      "A modifiable production system permits direct repository changes outside the transport landscape.",
      "SE06 > set system change option to not modifiable in production; evidence any temporary opening in the change record.", r.component));
  }
  return findings.length ? findings : [base("systemChange", "unknown", "No system-change rows in export.", [], 0,
    "Modifiability cannot be evidenced.", "SE06 > export system change option.")];
};

export const CHECKS: Record<string, CheckFn> = {
  dumps, jobs, updates, locks, transports, certificates, hanaAlerts, hanaBackup,
  workProcesses, spool, rfc, mail, clients, systemChange,
};

export function runChecks(inputs: Map<string, ExportInput>, cfg: Config, meta: Meta, reference: Date): Finding[] {
  const findings: Finding[] = [];
  for (const [id, fn] of Object.entries(CHECKS)) {
    const input = inputs.get(id);
    const schema = SCHEMA_BY_ID.get(id)!;
    if (!input || !input.present) {
      findings.push(base(id, "unknown",
        `No ${schema.fileBase}.csv/.json export supplied — ${schema.title} NOT checked.`,
        [`Expected file: ${schema.fileBase}.csv (or .json)`], 0,
        "A missing export is unknown risk, never a pass. Auditors treat absent evidence as a finding.",
        schema.exportHint));
      continue;
    }
    if (input.errors.length > 0) {
      findings.push(base(id, "unknown",
        `${schema.title} export could not be validated: ${input.errors[0]}`,
        input.errors, 0,
        "Invalid evidence cannot support a pass verdict.",
        `Fix the export and re-run. ${schema.exportHint}`));
      continue;
    }
    findings.push(...fn(input, { cfg, meta, reference }));
  }
  return findings.sort((a, b) =>
    SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
    a.checkId.localeCompare(b.checkId) || a.fingerprint.localeCompare(b.fingerprint));
}
