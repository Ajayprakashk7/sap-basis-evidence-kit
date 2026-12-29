import { DEFAULT_CONFIG, type Config } from "./types.js";
import { parseSapDate } from "./dates.js";

type Plain = Record<string, unknown>;

function deepMerge(base: Plain, override: Plain, path = ""): Plain {
  const out: Plain = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const here = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(base, key) && !(path === "" && key === "referenceDate")) throw new Error("Unknown config key. See README for the config schema.");
    if (key === "referenceDate" && path === "") {
      if (typeof value !== "string" || !parseSapDate(value)) throw new Error("Invalid config referenceDate.");
      out[key] = value; continue;
    }
    const baseValue = base[key];
    if (baseValue && typeof baseValue === "object" && !Array.isArray(baseValue)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`Config "${here}" must be an object.`);
      }
      out[key] = deepMerge(baseValue as Plain, value as Plain, here);
    } else {
      if (typeof value !== typeof baseValue && !(Array.isArray(baseValue) && Array.isArray(value))) {
        throw new Error(`Config "${here}" must be ${Array.isArray(baseValue) ? "an array" : `a ${typeof baseValue}`}, got ${typeof value}.`);
      }
      if (typeof baseValue === "number" && (typeof value !== "number" || !Number.isFinite(value) || value < 0))
        throw new Error("Invalid threshold value.");
      if (Array.isArray(baseValue) && (!Array.isArray(value) || value.length > 100 ||
        value.some((item) => typeof item !== "string" || item.length > 128))) throw new Error("Invalid pattern list.");
      out[key] = value;
    }
  }
  return out;
}

/** Merge a user JSON config over defaults, rejecting unknown keys and
 * wrong types with the exact path, so a typo never silently disables a check. */
export function mergeConfig(override: unknown): Config {
  if (override === undefined || override === null) return structuredClone(DEFAULT_CONFIG);
  if (typeof override !== "object" || Array.isArray(override)) throw new Error("Config must be a JSON object.");
  const merged = deepMerge(
    structuredClone(DEFAULT_CONFIG) as unknown as Plain,
    override as Plain,
  ) as unknown as Config;
  if (!["production", "non-production"].includes(merged.environment)) {
    throw new Error(`Config "environment" must be "production" or "non-production", got an unsupported value.`);
  }
  if (merged.thresholds.transports.warningReturnCode !== 4 || merged.thresholds.transports.errorReturnCode !== 8)
    throw new Error("SAP transport return-code semantics cannot be overridden.");
  for (const pattern of merged.criticalJobPatterns) {
    // Literal case-insensitive substrings, not arbitrary regex evaluation.
    if (!pattern.trim()) throw new Error("Empty critical job pattern.");
  }
  const t = merged.thresholds;
  for (const order of [
    [t.dumps.medium, t.dumps.high, t.dumps.critical],
    [t.jobs.medium, t.jobs.high, t.jobs.critical], [t.updates.high, t.updates.critical],
    [t.locks.mediumAgeHours, t.locks.highAgeHours],
    [t.certificates.criticalDays, t.certificates.highDays, t.certificates.mediumDays],
    [t.backup.fullHighHours, t.backup.fullCriticalHours], [t.backup.logHighHours, t.backup.logCriticalHours],
    [t.workProcesses.mediumPercent, t.workProcesses.highPercent, t.workProcesses.criticalPercent, 100],
    [t.spool.mediumPercent, t.spool.highPercent, t.spool.criticalPercent, 100],
    [t.rfc.mediumCount, t.rfc.highCount], [t.mail.mediumCount, t.mail.highCount],
  ]) if (order.some((v, i) => i > 0 && v < order[i - 1])) throw new Error("Threshold ordering invalid.");
  return merged;
}
