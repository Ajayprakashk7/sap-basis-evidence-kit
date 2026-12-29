export interface ColumnSpec { name: string; aliases: string[]; required?: boolean }
export interface ExportSchema {
  id: string;
  title: string;
  transaction: string;
  fileBase: string;
  columns: ColumnSpec[];
  exportHint: string;
}

const col = (name: string, aliases: string[] = [], required = false): ColumnSpec => ({ name, aliases, required });

export const SCHEMAS: ExportSchema[] = [
  { id: "dumps", title: "Short dumps", transaction: "ST22", fileBase: "dumps",
    exportHint: "ST22 > select period > list > System > List > Save > Local File > spreadsheet, or ALV export button.",
    columns: [col("date", ["dumpdate"], true), col("time"), col("user", ["username"]), col("program", ["report"]), col("exception", ["runtimeerror", "error"], true), col("shortText", ["shorttext", "description"])] },
  { id: "jobs", title: "Background jobs", transaction: "SM37", fileBase: "jobs",
    exportHint: "SM37 > status Cancelled (and Finished for context) > execute > ALV export to spreadsheet.",
    columns: [col("jobName", ["job", "name"], true), col("status", [], true), col("startDate", ["date"]), col("startTime", ["time"]), col("user", ["username", "createdby"])] },
  { id: "updates", title: "Update errors", transaction: "SM13", fileBase: "updates",
    exportHint: "SM13 > status Errors > execute > export list to spreadsheet.",
    columns: [col("date", ["createdate"], true), col("time"), col("user", ["username"]), col("transaction", ["tcode"]), col("status", [], true)] },
  { id: "locks", title: "Enqueue locks", transaction: "SM12", fileBase: "locks",
    exportHint: "SM12 > all clients/users > execute > export list. Keep date/time columns so lock age can be computed.",
    columns: [col("date", ["lockdate"], true), col("time", ["locktime"]), col("user", ["username"], true), col("table", ["tablename"]), col("lockObject", ["object", "argument"])] },
  { id: "transports", title: "Transport imports", transaction: "STMS", fileBase: "transports",
    exportHint: "STMS > import queue/history > export, or SE03 transport logs. Return code column is mandatory evidence.",
    columns: [col("transport", ["request", "transportrequest"], true), col("returnCode", ["rc", "returncode", "code"], true), col("importDate", ["date"]), col("importTime", ["time"]), col("system", ["targetsystem", "sid"]), col("description", ["shorttext"])] },
  { id: "certificates", title: "Certificates", transaction: "STRUST", fileBase: "certificates",
    exportHint: "STRUST > each PSE > certificate list with Valid To dates. One row per certificate.",
    columns: [col("name", ["certificate", "pse"], true), col("subject"), col("validTo", ["validto", "expiry", "expirydate", "notafter"], true), col("issuer")] },
  { id: "hanaAlerts", title: "HANA alerts", transaction: "DBACOCKPIT / HANA Studio", fileBase: "hana-alerts",
    exportHint: "DBACOCKPIT > Alerts, or HANA Studio alert list > export. Include severity.",
    columns: [col("alert", ["name", "check"], true), col("severity", ["priority"], true), col("value"), col("timestamp", ["date", "time"])] },
  { id: "hanaBackup", title: "HANA backup age", transaction: "DBACOCKPIT / HANA Studio", fileBase: "hana-backup",
    exportHint: "DBACOCKPIT > Backup catalog: last successful full/data and log backup timestamps, one row per type.",
    columns: [col("type", ["backuptype"], true), col("lastSuccessful", ["lastsuccessful", "timestamp", "date"], true), col("status")] },
  { id: "workProcesses", title: "Work process utilisation", transaction: "SM50", fileBase: "workprocesses",
    exportHint: "SM50 summary per work process type (DIA/BTC/UPD/...): total and busy counts. SM66 for all instances.",
    columns: [col("type", ["wptype"], true), col("total", ["count", "configured"], true), col("busy", ["used", "occupied"], true)] },
  { id: "spool", title: "Spool usage", transaction: "SP01 / SP12", fileBase: "spool",
    exportHint: "SP12 spool consistency/usage: used vs total spool numbers; SP01 oldest unprinted request date.",
    columns: [col("used", ["usednumbers"], true), col("total", ["totalnumbers", "max"], true), col("oldestDays", ["oldestrequestdays"])] },
  { id: "rfc", title: "tRFC/qRFC errors", transaction: "SM58 / SMQ1 / SMQ2", fileBase: "rfc",
    exportHint: "SM58 error list plus SMQ1 (outbound) and SMQ2 (inbound) queues in error: queue, status, count, oldest entry.",
    columns: [col("queue", ["destination", "name"], true), col("direction"), col("status", [], true), col("count", ["entries"]), col("oldestDate", ["date"])] },
  { id: "mail", title: "Failed mail", transaction: "SOST", fileBase: "mail",
    exportHint: "SOST > status Errors > export. Recipient column is anonymised in shared reports.",
    columns: [col("status", [], true), col("date"), col("count", ["messages"]), col("recipient", ["address"])] },
  { id: "clients", title: "Client openness", transaction: "SCC4", fileBase: "clients",
    exportHint: "SCC4 client list: client, role, whether changes/transports are allowed, protection level.",
    columns: [col("client", [], true), col("role", ["clientrole"]), col("changesAllowed", ["changes", "openness"], true), col("protectionLevel", ["protection"])] },
  { id: "systemChange", title: "System change option", transaction: "SE06", fileBase: "system-change",
    exportHint: "SE06 > System Change Option: global setting and per-component modifiability.",
    columns: [col("component", ["namespace", "name"], true), col("setting", ["modifiable", "status"], true)] },
];

export const SCHEMA_BY_ID = new Map(SCHEMAS.map((s) => [s.id, s]));
