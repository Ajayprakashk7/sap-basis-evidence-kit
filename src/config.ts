import { DEFAULT_CONFIG, type Config } from "./types.js";

type Plain = Record<string, unknown>;

function deepMerge(base: Plain, override: Plain, path = ""): Plain {
  const out: Plain = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const here = path ? `${path}.${key}` : key;
    if (!(key in base)) throw new Error(`Unknown config key "${here}". See README for the config schema.`);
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
    throw new Error(`Config "environment" must be "production" or "non-production", got "${merged.environment}".`);
  }
  return merged;
}
