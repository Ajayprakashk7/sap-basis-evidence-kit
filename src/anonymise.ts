import type { ExportInput, Report } from "./types.js";

/** Stable pseudonymisation for sharing evidence outside the customer.
 * SIDs, hostnames, usernames, client numbers, e-mails and IPs are replaced
 * with deterministic pseudonyms (same input value -> same pseudonym across
 * runs, assigned in sorted order), so diffs stay meaningful. */

export interface PseudonymMap { [original: string]: string }

const USER_FIELDS = ["user", "collectedBy"];
const HOST_FIELDS = ["hostname", "host", "server"];
const SID_FIELDS = ["system"];
const CLIENT_FIELDS = ["client"];

export function collectSensitiveValues(inputs: Map<string, ExportInput>, meta: Record<string, unknown>): PseudonymMap {
  const buckets: Record<string, Set<string>> = { SID: new Set(), host: new Set(), user: new Set(), client: new Set() };
  const add = (bucket: string, v: unknown) => {
    if (typeof v === "string" && v.trim() && v.trim() !== "?") buckets[bucket].add(v.trim());
  };
  for (const f of SID_FIELDS) add("SID", meta[f]);
  for (const f of HOST_FIELDS) add("host", meta[f]);
  for (const f of USER_FIELDS) add("user", meta[f]);
  for (const f of CLIENT_FIELDS) add("client", meta[f]);
  for (const input of inputs.values()) {
    for (const row of input.rows) {
      for (const f of USER_FIELDS) add("user", row[f]);
      for (const f of HOST_FIELDS) add("host", row[f]);
      for (const f of SID_FIELDS) add("SID", row[f]);
      for (const f of CLIENT_FIELDS) add("client", row[f]);
      if (row.recipient) add("user", row.recipient);
    }
  }
  const map: PseudonymMap = {};
  for (const [bucket, values] of Object.entries(buckets)) {
    [...values].sort().forEach((v, i) => {
      map[v] = bucket === "client" ? `client-${String(i + 1).padStart(3, "0")}` : `${bucket}-${i + 1}`;
    });
  }
  return map;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;

export function anonymiseText(text: string, map: PseudonymMap): string {
  let out = text;
  // Longest first so a hostname containing a SID is replaced whole.
  for (const [original, pseudo] of Object.entries(map).sort((a, b) => b[0].length - a[0].length)) {
    const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "g"), pseudo);
  }
  return out.replace(EMAIL_RE, "user@example.invalid").replace(IP_RE, "0.0.0.0");
}

export function anonymiseReport(report: Report, map: PseudonymMap): Report {
  const clone = JSON.parse(JSON.stringify(report)) as Report;
  clone.anonymised = true;
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") return anonymiseText(value, map);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") {
      for (const k of Object.keys(value as Record<string, unknown>)) {
        (value as Record<string, unknown>)[k] = walk((value as Record<string, unknown>)[k]);
      }
    }
    return value;
  };
  // Fingerprints keep check identity but must not leak subjects (transport
  // numbers are fine to keep; client numbers are not).
  walk(clone.findings);
  walk(clone.meta);
  if (clone.diff) { walk(clone.diff.newFindings); walk(clone.diff.resolvedFindings); walk(clone.diff.changedFindings); }
  return clone;
}
