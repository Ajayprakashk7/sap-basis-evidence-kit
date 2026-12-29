import { parseSapDate } from "./dates.js";
import { SCHEMA_BY_ID } from "./schemas.js";
import type { Row } from "./types.js";

export const num = (v: string | undefined): number => {
  if (typeof v !== "string" || !/^-?\d+(?:[.,]\d+)?$/.test(v.trim())) return NaN;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const count = (v: string | undefined, minimum = 0): boolean =>
  typeof v === "string" && /^\d+$/.test(v.trim()) && Number.isSafeInteger(num(v)) && num(v) >= minimum && num(v) <= 1_000_000_000;
const normalized = (v: string | undefined): string => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const inList = (v: string | undefined, values: string[]): boolean => values.includes(normalized(v));
export const jobError = (v?: string): boolean => inList(v, ["cancelled", "canceled", "aborted", "error", "failed"]);
export const updateError = (v?: string): boolean => inList(v, ["error", "failed", "aborted", "terminated", "failure"]);
export const rfcError = (v?: string): boolean => inList(v, ["error", "fail", "failed", "stop", "stopped", "sysfail", "cpicerr", "cpic error"]);
export const mailError = (v?: string): boolean => inList(v, ["error", "fail", "failed", "failure"]);
export const backupKind = (v?: string): "full" | "log" | null =>
  inList(v, ["full", "full data", "data", "full data backup", "data backup", "full backup"]) ? "full"
  : inList(v, ["log", "log backup"]) ? "log" : null;
export const backupFailed = (v?: string): boolean => inList(v, ["failed", "failure", "error", "cancelled", "canceled", "aborted"]);
export const clientOpen = (v?: string): boolean | null =>
  inList(v, ["yes", "y", "true", "1", "open", "allowed", "modifiable", "automatic recording of changes",
    "changes without automatic recording", "changes without automatic recording, no transports allowed"]) ? true
  : inList(v, ["no", "n", "false", "0", "closed", "not allowed", "not modifiable", "no changes allowed"]) ? false : null;
export const productionRole = (v?: string): boolean => inList(v, ["p", "production"]);
export const isGlobalComponent = (v?: string): boolean => inList(v, ["global", "global setting", "global system change option"]);
export const modifiable = (v?: string): boolean | null =>
  inList(v, ["modifiable", "restricted modifiability", "restricted modifiable", "yes", "true", "1"]) ? true
  : inList(v, ["not modifiable", "no", "false", "0"]) ? false : null;
export const transportRc = (v?: string): number | null => {
  if (!count(v)) return null;
  const n = num(v);
  return [0, 4, 6, 8, 12, 13, 14, 16].includes(n) ? n : null;
};
const validPast = (date: string | undefined, time: string | undefined, reference: Date): boolean => {
  const parsed = parseSapDate(date, time);
  return !!parsed && parsed.getTime() <= reference.getTime();
};
export const hasExplicitTime = (date?: string, time?: string): boolean => !!time?.trim() ||
  typeof date === "string" && (/^\d{8}[ T]?\d{4}(?:\d{2})?$/.test(date.trim()) || /[ T](?:\d{1,2}:\d{2}|\d{4}(?:\d{2})?$)/.test(date.trim()));
const optionalDate = (date: string | undefined, time: string | undefined, reference: Date): boolean =>
  !date && !time || !!date && validPast(date, time, reference);

/** Normalized input contract, deliberately not an attempt to infer all SAP
 * localized status texts/codes. Unrecognized values are unassessed. */
export function rowIsValid(id: string, row: Row, reference: Date): boolean {
  const schema = SCHEMA_BY_ID.get(id)!;
  if (!row || typeof row !== "object" || schema.columns.some((c) => c.required &&
    (typeof row[c.name] !== "string" || !row[c.name].trim()))) return false;
  if (Object.values(row).some((v) => typeof v !== "string")) return false;
  switch (id) {
    case "dumps": return validPast(row.date, row.time, reference);
    case "jobs": return (jobError(row.status) || inList(row.status, ["finished", "scheduled", "released", "ready", "active", "running", "planned"])) &&
      optionalDate(row.startDate, row.startTime, reference);
    case "updates": return (updateError(row.status) || inList(row.status, ["initial", "started", "finished", "completed", "processed", "ok", "successful", "success"])) &&
      validPast(row.date, row.time, reference);
    case "locks": return validPast(row.date, row.time, reference) &&
      hasExplicitTime(row.date, row.time);
    case "transports": return transportRc(row.returnCode) !== null && optionalDate(row.importDate, row.importTime, reference);
    case "certificates": return !!parseSapDate(row.validTo);
    case "hanaAlerts": return inList(row.severity, ["critical", "high", "error", "red", "medium", "warning", "yellow", "low", "info", "information", "green"]);
    case "hanaBackup": return backupKind(row.type) !== null && hasExplicitTime(row.lastSuccessful) && validPast(row.lastSuccessful, undefined, reference) &&
      (!row.status || backupFailed(row.status) || inList(row.status, ["successful", "success", "completed", "ok"]));
    case "workProcesses": return count(row.total, 1) && count(row.busy) && num(row.busy) <= num(row.total);
    case "spool": return count(row.total, 1) && count(row.used) && num(row.used) <= num(row.total) &&
      (row.oldestDays === undefined || row.oldestDays === "" || count(row.oldestDays));
    case "rfc": return (rfcError(row.status) || inList(row.status, ["ready", "running", "processed", "executed", "ok", "success", "successful", "waiting"])) &&
      (row.count === undefined || count(row.count, rfcError(row.status) ? 1 : 0)) && optionalDate(row.oldestDate, undefined, reference);
    case "mail": return (mailError(row.status) || inList(row.status, ["sent", "success", "successful", "waiting", "queued"])) &&
      (row.count === undefined || count(row.count, mailError(row.status) ? 1 : 0)) && optionalDate(row.date, undefined, reference);
    case "clients": return /^\d{3}$/.test(row.client) && clientOpen(row.changesAllowed) !== null &&
      (!row.role || productionRole(row.role) || inList(row.role, ["t", "test", "c", "customizing", "d", "demo", "e", "education", "s", "sap reference", "sandbox", "development"]));
    case "systemChange": return modifiable(row.setting) !== null;
    default: return false;
  }
}
