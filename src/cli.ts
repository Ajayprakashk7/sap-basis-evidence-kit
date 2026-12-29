#!/usr/bin/env node
import { closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { anonymiseReport } from "./anonymise.js";
import { mergeConfig } from "./config.js";
import { diffReports, validateReport } from "./diff.js";
import { loadExports } from "./loader.js";
import { MAX_FILE_BYTES, readBounded, readJson } from "./io.js";
import { privateDestination, privateDirectory, privateRegular } from "./private-path.js";
import { buildReport, renderHtml, renderMarkdown, VERSION } from "./report.js";
import { SCHEMAS } from "./schemas.js";
import { SEVERITY_RANK, type Severity } from "./types.js";

const HELP = `sap-evidence v${VERSION} — offline SAP BASIS normalized-export reports.

Usage:
  sap-evidence check <export-folder> [options]
  sap-evidence init <folder>            Create unfilled CSV templates + meta.json
  sap-evidence init-key <file>          Create new private 32-byte comparison key
  sap-evidence schemas                  Print documented export schemas
  sap-evidence --help | --version

check options:
  --out <dir>          Output folder (default: current folder)
  --name <base>        Safe report base name (default: evidence-report)
  --format <list>      Comma list: md,html,json (default: md,html,json)
  --config <file>      JSON config
  --private            Full local details; never share this report
  --anonymise          Safe pseudonymised summary (default)
  --scope-key <file>   Private key for comparing pseudonymised reports
  --previous <file>    Comparable schema v2 report, same mode/scope/policy
  --fail-on <level>    Exit 2 at/above: critical|high|medium|low|unknown|never
                       (default: high). Exit 1 for remaining non-PASS, 0 for PASS.
Outputs never overwrite existing reports; choose a new name or folder.
No SAP access is used. Review scope and status in the appropriate transaction.`;

const VALUE_FLAGS = new Set(["--out", "--name", "--format", "--config", "--scope-key", "--previous", "--fail-on"]);
const BOOL_FLAGS = new Set(["--private", "--anonymise"]);
class UsageError extends Error {}
function parseCheck(args: string[]): { dir: string; values: Map<string, string>; flags: Set<string> } {
  if (!args.length || args[0].startsWith("--")) throw new UsageError("Specify an export folder before options.");
  const dir = args[0], values = new Map<string, string>(), flags = new Set<string>();
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (values.has(arg) || flags.has(arg)) throw new UsageError("Duplicate option.");
    if (VALUE_FLAGS.has(arg)) {
      if (i + 1 >= args.length || args[i + 1].startsWith("--")) throw new UsageError("Option value missing.");
      values.set(arg, args[++i]);
    } else if (BOOL_FLAGS.has(arg)) flags.add(arg);
    else throw new UsageError("Unknown option.");
  }
  if (flags.has("--private") && flags.has("--anonymise")) throw new UsageError("Choose only one privacy mode.");
  if (flags.has("--private") && values.has("--scope-key")) throw new UsageError("Scope key is for pseudonymised comparisons only.");
  return { dir, values, flags };
}
function cmdCheck(args: string[]): number {
  const { dir, values, flags } = parseCheck(args);
  const outDir = values.get("--out") ?? ".";
  const name = values.get("--name") ?? "evidence-report";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name) || name.endsWith(".")) throw new UsageError("Invalid report base name.");
  const formats = (values.get("--format") ?? "md,html,json").split(",").map((s) => s.trim());
  if (formats.some((f) => !["md", "html", "json"].includes(f)) || new Set(formats).size !== formats.length)
    throw new UsageError("Invalid or duplicate output format.");
  const failOn = values.get("--fail-on") ?? "high";
  if (failOn !== "never" && (!Object.hasOwn(SEVERITY_RANK, failOn) || failOn === "ok")) throw new UsageError("Invalid fail-on threshold.");
  const configFile = values.get("--config");
  const cfg = mergeConfig(configFile ? readJson(configFile, 64 * 1024) : undefined);
  const { meta, inputs } = loadExports(dir);
  let report = buildReport(inputs, meta, cfg);
  let key: Buffer | undefined;
  const keyFile = values.get("--scope-key");
  if (keyFile) {
    let real: string;
    try { real = privateRegular(keyFile); key = readBounded(real, 32); privateRegular(real); }
    catch { throw new UsageError("Scope key requires verified owner-only, ACL-free private file and parent on a supported platform."); }
    if (key.length !== 32) throw new UsageError("Invalid scope key length.");
  }
  if (!flags.has("--private")) report = anonymiseReport(report, {}, key);
  const previousFile = values.get("--previous");
  if (previousFile) {
    let previous;
    try { previous = validateReport(readJson(flags.has("--private") ? privateRegular(previousFile) : previousFile)); }
    catch { throw new UsageError("Previous report invalid or incompatible; schema v2 is required. Start a new baseline from current evidence."); }
    try { report.diff = diffReports(previous, report); }
    catch { throw new UsageError("Previous report is not comparable; require same identified scope, policy, privacy mode and the same scope key for pseudonymised reports."); }
  }
  // Render before writing, refuse overwrites and path traversal. Roll back only
  // files created by this invocation if a write fails. Local trusted output
  // directory required; not an atomic filesystem transaction.
  const results = formats.map((f) => ({
    path: join(outDir, `${name}.${f}`),
    text: f === "md" ? renderMarkdown(report) : f === "html" ? renderHtml(report) : JSON.stringify(report, null, 2) + "\n",
  }));
  if (results.some((x) => Buffer.byteLength(x.text, "utf8") > MAX_FILE_BYTES)) throw new UsageError("Report exceeds output size limit; use a smaller evidence set.");
  const sourceRoot = realpathSync(dir);
  const sourceStat = lstatSync(sourceRoot);
  // Compare actual directory identity, not only string prefixes. This catches
  // case aliases on macOS and intermediate symbolic-link aliases before mkdir.
  function insideInput(path: string): boolean {
    let here = resolve(path);
    for (;;) {
      if (existsSync(here)) {
        here = realpathSync(here);
        const stat = lstatSync(here);
        if (stat.dev === sourceStat.dev && stat.ino === sourceStat.ino) return true;
      }
      const parent = dirname(here);
      if (parent === here) return false;
      here = parent;
    }
  }
  if (insideInput(outDir)) throw new UsageError("Output folder must be outside the export folder.");
  if (flags.has("--private")) {
    try { privateDirectory(outDir); }
    catch { throw new UsageError("Private report requires a pre-existing owner-only, ACL-free directory on a supported platform."); }
  } else mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const outStat = lstatSync(outDir);
  if (!outStat.isDirectory() || outStat.isSymbolicLink()) throw new UsageError("Output must be a trusted directory.");
  const actualOut = realpathSync(outDir);
  if (insideInput(actualOut)) throw new UsageError("Output folder must be outside the export folder.");
  for (const result of results) result.path = join(actualOut, basename(result.path));
  if (results.some((x) => existsSync(x.path))) throw new UsageError("Report already exists; choose a new name or folder.");
  const written: { path: string; dev: number; ino: number }[] = [];
  try {
    for (const result of results) {
      const fd = openSync(result.path, "wx", 0o600);
      try {
        const identity = fstatSync(fd);
        written.push({ path: result.path, dev: identity.dev, ino: identity.ino });
        if (flags.has("--private")) privateRegular(result.path, fd);
        writeFileSync(fd, result.text);
        if (flags.has("--private")) privateRegular(result.path, fd);
      } finally { closeSync(fd); }
    }
  } catch {
    for (const file of written) {
      try {
        const identity = lstatSync(file.path);
        if (identity.isFile() && identity.dev === file.dev && identity.ino === file.ino) unlinkSync(file.path);
      } catch { /* inspection required */ }
    }
    throw new Error("Output write failed.");
  }
  console.log(`Verdict: ${report.verdict} (critical ${report.counts.critical}, high ${report.counts.high}, ` +
    `medium ${report.counts.medium}, low ${report.counts.low}, ok ${report.counts.ok}, unknown ${report.counts.unknown})`);
  if (report.diff) console.log(`Diff: ${report.diff.newFindings.length} new, ${report.diff.resolvedFindings.length} resolved, ${report.diff.changedFindings.length} changed, ${report.diff.unassessedFindings.length} unassessed.`);
  console.log(`Wrote ${written.length} report file(s). Mode: ${report.anonymised ? "pseudonymised summary" : "PRIVATE full detail"}.`);
  if (failOn === "never") return 0;
  const worst = Math.max(...report.findings.map((f) => SEVERITY_RANK[f.severity]));
  if (worst >= SEVERITY_RANK[failOn as Severity]) return 2;
  return report.verdict === "PASS" ? 0 : 1;
}
function cmdInit(args: string[]): number {
  if (args.length !== 1 || args[0].startsWith("--")) throw new UsageError("Specify exactly one template folder.");
  const dir = args[0];
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new UsageError("Template folder must be a directory.");
  for (const schema of SCHEMAS) {
    const path = join(dir, `${schema.fileBase}.csv`);
    if (!existsSync(path)) writeFileSync(path, schema.columns.map((c) => c.name).join(";") + "\n", { flag: "wx", mode: 0o600 });
  }
  const metaPath = join(dir, "meta.json");
  if (!existsSync(metaPath)) writeFileSync(metaPath, JSON.stringify({
    system: "", scope: "", environment: "production", collectedAt: new Date().toISOString(), zeroRowExports: [],
  }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log("Unfilled templates created. Supply normalized evidence and explicitly attest verified empty exports.");
  return 0;
}
function cmdKey(args: string[]): number {
  if (args.length !== 1 || args[0].startsWith("--")) throw new UsageError("Specify one new scope-key file.");
  let destination: string;
  try { destination = privateDestination(args[0]); }
  catch { throw new UsageError("Key generation requires a pre-existing owner-only, ACL-free parent on a supported platform."); }
  const fd = openSync(destination, "wx", 0o600);
  let created: ReturnType<typeof fstatSync> | undefined;
  try {
    created = fstatSync(fd);
    // No secret bytes exist until the empty file and parent pass metadata checks.
    privateRegular(destination, fd);
    writeFileSync(fd, randomBytes(32));
    privateRegular(destination, fd);
  } catch {
    try {
      const identity = lstatSync(destination);
      if (created && identity.isFile() && identity.dev === created.dev && identity.ino === created.ino) unlinkSync(destination);
    } catch { /* inspection required */ }
    throw new UsageError("Key file could not be verified secure.");
  } finally { closeSync(fd); }
  console.log("New private comparison key created. Keep it local and back it up securely.");
  return 0;
}
function cmdSchemas(): number {
  for (const s of SCHEMAS) {
    console.log(`${s.fileBase}.csv — ${s.title} (${s.transaction})`);
    console.log(`  columns: ${s.columns.map((c) => c.name + (c.required ? "*" : "")).join(", ")}  (* required)`);
    console.log(`  export: ${s.exportHint}`);
  }
  return 0;
}
const [command, ...rest] = process.argv.slice(2);
try {
  let code: number;
  if ((!command || command === "--help" || command === "-h") && !rest.length) { console.log(HELP); code = 0; }
  else if ((command === "--version" || command === "-v") && !rest.length) { console.log(VERSION); code = 0; }
  else if (command === "check") code = cmdCheck(rest);
  else if (command === "init") code = cmdInit(rest);
  else if (command === "init-key") code = cmdKey(rest);
  else if (command === "schemas" && !rest.length) code = cmdSchemas();
  else throw new UsageError("Unknown command or arguments. See --help.");
  process.exit(code);
} catch (e) {
  // Never print arbitrary OS/JSON parser errors: they can quote private input.
  console.error(e instanceof UsageError ? `Error: ${e.message}` : "Error: input, configuration, prior report or output could not be validated. No successful report claimed.");
  process.exit(64);
}
