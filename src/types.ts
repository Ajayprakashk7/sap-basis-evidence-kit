export type Severity = "critical" | "high" | "medium" | "low" | "ok" | "unknown";

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 5, high: 4, medium: 3, low: 2, unknown: 1, ok: 0,
};

export type Row = Record<string, string>;

export interface ExportInput {
  /** Logical export id, e.g. "dumps". */
  id: string;
  fileName: string | null;
  present: boolean;
  rows: Row[];
  warnings: string[];
  errors: string[];
  sha256: string | null;
}

export interface Meta {
  system?: string;
  client?: string;
  environment?: "production" | "non-production";
  collectedAt?: string;
  collectedBy?: string;
  hostname?: string;
  scope?: string;
  zeroRowExports?: string[];
}

export interface Finding {
  checkId: string;
  title: string;
  severity: Severity;
  summary: string;
  /** Stable identity for diffing: checkId + subject key. */
  fingerprint: string;
  evidence: string[];
  rationale: string;
  verifyTransaction: string;
  fix: string;
  count: number;
}

export interface Report {
  schemaVersion: 2;
  comparisonId: string | null;
  tool: { name: string; version: string };
  generatedAt: string;
  referenceDate: string;
  meta: Meta;
  anonymised: boolean;
  verdict: "PASS" | "WARN" | "FAIL" | "INCOMPLETE";
  counts: Record<Severity, number>;
  findings: Finding[];
  inputs: Array<Omit<ExportInput, "rows"> & { rowCount: number }>;
  diff?: ReportDiff;
}

export interface ReportDiff {
  newFindings: Finding[];
  resolvedFindings: Finding[];
  unassessedFindings: Finding[];
  changedFindings: Array<{ fingerprint: string; title: string; from: Severity; to: Severity }>;
}

export interface Thresholds {
  dumps: { medium: number; high: number; critical: number; sameExceptionCritical: number };
  jobs: { medium: number; high: number; critical: number };
  updates: { high: number; critical: number };
  locks: { mediumAgeHours: number; highAgeHours: number };
  transports: { warningReturnCode: number; errorReturnCode: number };
  certificates: { mediumDays: number; highDays: number; criticalDays: number };
  backup: { fullHighHours: number; fullCriticalHours: number; logHighHours: number; logCriticalHours: number };
  workProcesses: { mediumPercent: number; highPercent: number; criticalPercent: number };
  spool: { mediumPercent: number; highPercent: number; criticalPercent: number; oldestMediumDays: number };
  rfc: { mediumCount: number; highCount: number; highAgeDays: number };
  mail: { mediumCount: number; highCount: number; highAgeDays: number };
}

export interface Config {
  environment: "production" | "non-production";
  /** ISO date/datetime used as "now" for age calculations. Defaults to meta.collectedAt, else generation time. */
  referenceDate?: string;
  criticalJobPatterns: string[];
  thresholds: Thresholds;
}

export const DEFAULT_CONFIG: Config = {
  environment: "production",
  criticalJobPatterns: ["PAYROLL", "FI_POST", "BILLING", "INVOICE", "BACKUP", "ARCHIV"],
  thresholds: {
    dumps: { medium: 1, high: 10, critical: 50, sameExceptionCritical: 20 },
    jobs: { medium: 1, high: 5, critical: 20 },
    updates: { high: 1, critical: 10 },
    locks: { mediumAgeHours: 4, highAgeHours: 24 },
    transports: { warningReturnCode: 4, errorReturnCode: 8 },
    certificates: { mediumDays: 90, highDays: 30, criticalDays: 7 },
    backup: { fullHighHours: 26, fullCriticalHours: 48, logHighHours: 2, logCriticalHours: 8 },
    workProcesses: { mediumPercent: 70, highPercent: 80, criticalPercent: 90 },
    spool: { mediumPercent: 70, highPercent: 85, criticalPercent: 95, oldestMediumDays: 30 },
    rfc: { mediumCount: 1, highCount: 100, highAgeDays: 7 },
    mail: { mediumCount: 1, highCount: 50, highAgeDays: 3 },
  },
};
