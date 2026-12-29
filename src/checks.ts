import { ageDays, ageHours, fmtDate, parseSapDate } from "./dates.js";
import { SCHEMA_BY_ID } from "./schemas.js";
import type { Config, ExportInput, Finding, Meta, Row, Severity } from "./types.js";
import { SEVERITY_RANK } from "./types.js";
import { num, jobError, updateError, rfcError, mailError, backupKind, backupFailed, clientOpen,
  productionRole, modifiable, transportRc, rowIsValid, isGlobalComponent, hasExplicitTime } from "./validation.js";

interface Ctx { cfg: Config; meta: Meta; reference: Date }
type CheckFn = (input: ExportInput, ctx: Ctx) => Finding[];

const maxSev = (a: Severity, b: Severity): Severity => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b);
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
  else if (rows.length) sev = "low";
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
  const cancelled = input.rows.filter((r) => jobError(r.status));
  const patterns = cfg.criticalJobPatterns.map((p) => p.toLowerCase());
  const criticalJobs = cancelled.filter((r) => patterns.some((p) => r.jobName.toLowerCase().includes(p)));
  let sev: Severity = "ok";
  if (cancelled.length >= t.critical || criticalJobs.length > 0) sev = criticalJobs.length > 0 ? "critical" : "high";
  if (cancelled.length >= t.critical) sev = "critical";
  else if (cancelled.length >= t.high) sev = maxSev(sev, "high");
  else if (cancelled.length >= t.medium) sev = maxSev(sev, "medium");
  else if (cancelled.length) sev = maxSev(sev, "low");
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
  const errors = input.rows.filter((r) => updateError(r.status));
  const sev: Severity = errors.length >= t.critical ? "critical" : errors.length >= t.high ? "high" : errors.length ? "low" : "ok";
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
  const sev: Severity = !oldest ? (input.rows.length ? "unknown" : "ok") : oldest.hours >= t.highAgeHours ? "high" : oldest.hours >= t.mediumAgeHours ? "medium" : input.rows.length ? "low" : "ok";
  return [base("locks", sev,
    input.rows.length === 0 ? "No enqueue locks." : `${input.rows.length} lock(s); oldest ${oldest ? Math.round(oldest.hours) + "h" : "age unknown"}; ${old.length} older than ${t.mediumAgeHours}h.`,
    aged.slice(0, 10).map((x) => `${x.r.user} on ${x.r.table || x.r.lockObject || "?"} — ${Math.round(x.hours)}h old`),
    input.rows.length,
    "Stale locks block other users and batch jobs; locks surviving overnight usually mean a dead session or forgotten transaction.",
    "SM12 > confirm with lock owner, then delete only confirmed stale locks; check SM50/SM66 for the owning session.")];
};

const transports: CheckFn = (input, { cfg }) => {
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const rc = transportRc(r.returnCode);
    if (rc === null) continue;
    if (rc >= 8) {
      findings.push(base("transports", "critical",
        rc >= 12 ? `Transport ${r.transport}: terminated with return code ${rc}.`
          : `Transport ${r.transport}: import step errors, return code ${rc}.`,
        [`${r.transport} RC=${rc} ${r.importDate ?? ""} ${r.description ?? ""}`.trim()], 1,
        rc >= 12 ? "The transport was terminated; completion and object consistency cannot be assumed." :
          "RC 8 means transport steps failed for individual objects; completion is not established.",
        "STMS > inspect the import history and transport log; coordinate authorized remediation with the change owner.", r.transport));
    } else if (rc >= 4) {
      findings.push(base("transports", "medium",
        rc === 6 ? `Transport ${r.transport}: return code 6, post-processing required.` :
          `Transport ${r.transport}: return code 4, warnings.`,
        [`${r.transport} RC=${rc} ${r.importDate ?? ""} ${r.description ?? ""}`.trim()], 1,
        rc === 6 ? "RC 6 indicates post-processing is required; it is not a clean import." :
          "RC 4 warnings must be inspected and verified against the transport log.",
        rc === 6 ? "STMS > inspect the required post-processing and coordinate completion with the owner." :
          "STMS > transport log; confirm the warning is expected and record the decision.", r.transport));
    }
  }
  if (findings.length === 0) {
    findings.push(base("transports", "ok", `All ${input.rows.length} transport import(s) returned RC 0.`,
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
    }
  }
  if (findings.length === 0) {
    findings.push(base("certificates", "ok", `All ${input.rows.length} certificate(s) valid beyond ${t.mediumDays} days.`,
      input.rows.map((r) => `${r.name} validTo=${r.validTo}`), input.rows.length,
      "Certificate runway beyond a quarter gives time for planned renewal.", "No action; keep the expiry watch in the daily check."));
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
  let sawFull = false, sawLog = false;
  for (const r of input.rows) {
    const when = parseSapDate(r.lastSuccessful);
    const isLog = backupKind(r.type) === "log";
    if (isLog) sawLog = true; else sawFull = true;
    if (!when) {
      findings.push(base("hanaBackup", "unknown", `${r.type} backup: unparseable timestamp "${r.lastSuccessful}".`,
        [`${r.type} lastSuccessful=${r.lastSuccessful}`], 1,
        "Backup age that cannot be computed cannot be evidenced.", "DBACOCKPIT > Backup catalog; fix export format.", r.type));
      continue;
    }
    const hours = ageHours(when, reference);
    const high = isLog ? t.logHighHours : t.fullHighHours;
    const crit = isLog ? t.logCriticalHours : t.fullCriticalHours;
    const sev: Severity = hours >= crit ? "critical" : backupFailed(r.status) || hours >= high ? "high" : "ok";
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
  if (!sawLog) findings.push(base("hanaBackup", "unknown", "No log backup row in export — log backup age cannot be evidenced.", [],
    0, "Missing evidence is not evidence of log backups.", "Verify the log backup policy and export the last successful log backup.", "log"));
  return findings;
};

const workProcesses: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.workProcesses;
  const findings: Finding[] = [];
  for (const r of input.rows) {
    const total = num(r.total), busy = num(r.busy);
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(busy)) continue;
    const pct = (busy / total) * 100;
    const sev: Severity = pct >= t.criticalPercent ? "critical" : pct >= t.highPercent ? "high" : pct >= t.mediumPercent ? "medium" : "ok";
    findings.push(base("workProcesses", sev,
      `${r.type} work processes ${busy}/${total} busy (${Math.round(pct)}%).`,
      [`${r.type}: ${busy}/${total} = ${Math.round(pct)}%`], busy,
      "Saturated dialog/update work processes queue users and postings; 100% DIA means the system feels hung.",
      "SM50/SM66 > identify long-running sessions; check SM21 and ST03N before restarting anything.", r.type));
  }
  return findings.length ? findings : [base("workProcesses", "unknown", "No usable work-process rows (total/busy).", [], 0,
    "Utilisation cannot be evidenced from this export.", "Re-export SM50 summary with total and busy counts per type.")];
};

const spool: CheckFn = (input, { cfg }) => {
  const t = cfg.thresholds.spool;
  if (!input.rows.length) return [base("spool", "unknown", "No spool capacity rows.", [], 0,
    "Spool headroom cannot be evidenced.", "SP12 > export used/total spool numbers.")];
  const details = input.rows.map((r) => {
    const used = num(r.used), total = num(r.total), oldest = num(r.oldestDays);
    const pct = 100 * used / total;
    let sev: Severity = pct >= t.criticalPercent ? "critical" : pct >= t.highPercent ? "high" : pct >= t.mediumPercent ? "medium" : "ok";
    if (Number.isFinite(oldest) && oldest >= t.oldestMediumDays) sev = maxSev(sev, "medium");
    return { used, total, oldest, pct, sev };
  });
  const sev = details.reduce<Severity>((worst, d) => maxSev(worst, d.sev), "ok");
  const maxPct = Math.max(...details.map((d) => d.pct));
  return [base("spool", sev,
    `Spool: ${details.length} capacity row(s); highest usage ${Math.round(maxPct)}%.`,
    details.slice(0, 10).map((d) => `${d.used}/${d.total} used (${Math.round(d.pct)}%)${Number.isFinite(d.oldest) ? `; oldest ${d.oldest} day(s)` : ""}`),
    details.length, "Exhausted spool numbers stop printing and job spool output.",
    "SP01/SP12 > verify capacity/retention and coordinate remediation with the owner.")];
};

const rfc: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.rfc;
  const errors = input.rows.filter((r) => rfcError(r.status));
  const total = errors.reduce((sum, r) => sum + (Number.isFinite(num(r.count)) ? num(r.count) : 1), 0);
  const oldestDays = Math.max(0, ...errors.map((r) => {
    const d = parseSapDate(r.oldestDate);
    return d ? ageDays(d, reference) : 0;
  }));
  const sev: Severity = total >= t.highCount || oldestDays >= t.highAgeDays ? "high" : total >= t.mediumCount ? "medium" : errors.length ? "low" : "ok";
  return [base("rfc", sev,
    errors.length === 0 ? "No tRFC/qRFC queues in error." : `${errors.length} queue(s)/destination(s) in error, ${total} entr(ies), oldest ${Math.round(oldestDays)} day(s).`,
    errors.slice(0, 10).map((r) => `${r.queue} ${r.direction ?? ""} status=${r.status} count=${r.count || 1} oldest=${r.oldestDate || "?"}`),
    total,
    "Stuck queues silently stop IDocs and integrations; age matters more than count for business impact.",
    "SM58/SMQ1/SMQ2 > analyse error, fix destination/partner, then execute/retry queues in order.")];
};

const mail: CheckFn = (input, { cfg, reference }) => {
  const t = cfg.thresholds.mail;
  const failed = input.rows.filter((r) => mailError(r.status));
  const total = failed.reduce((sum, r) => sum + (Number.isFinite(num(r.count)) ? num(r.count) : 1), 0);
  const oldestDays = Math.max(0, ...failed.map((r) => {
    const d = parseSapDate(r.date);
    return d ? ageDays(d, reference) : 0;
  }));
  const sev: Severity = total >= t.highCount || oldestDays >= t.highAgeDays ? "high" : total >= t.mediumCount ? "medium" : failed.length ? "low" : "ok";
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
    const isProdRole = productionRole(r.role) || cfg.environment === "production";
    const open = clientOpen(r.changesAllowed) === true;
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
  const globals = input.rows.filter(r => isGlobalComponent(r.component));
  const settings = globals.map(r => modifiable(r.setting));
  // SAP's SE06 global switch governs Repository editing. Component and
  // namespace-level permissions are effective only when the global setting
  // is modifiable; this is not a check of client-specific customizing.
  const globalKnown = globals.length === 1 && settings[0] !== null &&
    !/restricted/i.test(globals[0].setting);
  const globalOpen = globalKnown && settings[0] === true;
  if (!globalKnown) {
    findings.push(base("systemChange", "unknown", "SE06 global setting missing, conflicting or unsupported.",
      [], globals.length, "Component settings alone cannot establish the effective Repository change state.",
      "SE06 > export a single normalized Global setting and the component settings; verify SCC4 separately.", "global"));
    // Do not treat an incomplete export as green. A reported global open
    // state remains important evidence even if another row conflicts.
    if (settings.includes(true)) findings.push(base("systemChange", cfg.environment === "production" ? "high" : "low",
      "At least one global row reports modifiability, but the effective global setting is ambiguous.",
      [], globals.length, "An ambiguous global state must be verified before any change.",
      "SE06 > verify the actual global setting and reconcile the export.", "global-open-observed"));
  } else {
    findings.push(base("systemChange", globalOpen ? (cfg.environment === "production" ? "high" : "low") : "ok",
      globalOpen ? "SE06 global Repository setting is modifiable." : "SE06 global Repository setting is not modifiable.",
      [`Global = ${globals[0].setting}`], 1,
      "The global switch controls effective Repository modifiability, not client-specific customizing.",
      "SE06 > verify the approved global setting; separately review SCC4 for client-specific changes.", "global"));
  }
  for (const r of input.rows.filter(r => !isGlobalComponent(r.component))) {
    const configured = modifiable(r.setting) === true;
    const severity: Severity = !globalKnown ? "unknown" : configured && globalOpen && cfg.environment === "production" ? "high" :
      configured ? "low" : "ok";
    const effective = !globalKnown ? "effective state unassessed" : globalOpen && configured ? "effective modifiability permitted by global setting" :
      configured && !globalOpen ? "configured modifiability is blocked by closed global setting" : "not modifiable under supplied settings";
    findings.push(base("systemChange", severity, `Component ${r.component}: ${r.setting}; ${effective}.`,
      [`${r.component} = ${r.setting}`], 1,
      "Component configuration must be interpreted together with the global Repository switch.",
      "SE06 > confirm component and global settings against approved change controls.", r.component));
  }
  return findings;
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
    const referenceInput = cfg.referenceDate ?? meta.collectedAt;
    if ((id === "hanaBackup" || id === "locks" && input.rows.length > 0) && referenceInput && !hasExplicitTime(referenceInput)) {
      findings.push(base(id, "unknown", `${schema.title}: reference timestamp lacks time-of-day precision.`,
        [], 0, "A date alone cannot establish an hour-scale age.",
        "Supply a normalized collection timestamp including time and time zone.", "reference-precision"));
      continue;
    }
    const valid = input.rows.filter((row) => rowIsValid(id, row, reference));
    const invalidCount = input.rows.length - valid.length;
    const incomplete = input.errors.length > 0 || invalidCount > 0;
    // Preserve valid serious findings even when another row is invalid, but
    // never emit a clean check for incomplete evidence.
    if (!incomplete || valid.length > 0) {
      const result = fn({ ...input, rows: valid }, { cfg, meta, reference });
      findings.push(...(incomplete ? result.filter((f) => f.severity !== "ok") : result));
    }
    if (incomplete) findings.push(base(id, "unknown",
      `${schema.title}: incomplete evidence (${input.errors.length} structural problem(s), ${invalidCount} invalid row(s)).`,
      [], invalidCount + input.errors.length,
      "Invalid, missing or unsupported evidence cannot establish a clean check.",
      `Correct the normalized export and re-run. ${schema.exportHint}`, "incomplete"));

  }
  return findings.sort((a, b) =>
    SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
    a.checkId.localeCompare(b.checkId) || a.fingerprint.localeCompare(b.fingerprint));
}
