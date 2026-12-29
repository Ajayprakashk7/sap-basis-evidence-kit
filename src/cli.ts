#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anonymiseReport, collectSensitiveValues } from "./anonymise.js";
import { mergeConfig } from "./config.js";
import { diffReports } from "./diff.js";
import { loadExports } from "./loader.js";
import { buildReport, renderHtml, renderMarkdown, VERSION } from "./report.js";
import { SCHEMAS } from "./schemas.js";
import { SEVERITY_RANK, type Report, type Severity } from "./types.js";

const HELP = `sap-evidence v${VERSION} — offline SAP BASIS health-check evidence from standard exports.

Usage:
  sap-evidence check <export-folder> [options]
  sap-evidence init <folder>            Create template export files + meta.json
  sap-evidence schemas                  Print documented export schemas
  sap-evidence --help | --version

check options:
  --out <dir>          Output folder (default: current folder)
  --name <base>        Report base name (default: evidence-report)
  --format <list>      Comma list: md,html,json (default: md,html,json)
  --config <file>      JSON config: thresholds, environment, criticalJobPatterns
  --anonymise          Replace SIDs/hosts/users/clients with stable pseudonyms
  --previous <file>    Previous report JSON to diff against (new/resolved/changed)
  --fail-on <level>    Exit 2 at/above: critical|high|medium|low|unknown|never
                       (default: high). Exit 1 = medium/low/unknown present, 0 = pass.

No SAP system access is used. Inputs are CSV/JSON exports you collect yourself.`;

function argValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function cmdCheck(args: string[]): number {
  const dir = args.find((a) => !a.startsWith("--") && a !== argValue(args, "--out") && a !== argValue(args, "--name")
    && a !== argValue(args, "--format") && a !== argValue(args, "--config")
    && a !== argValue(args, "--previous") && a !== argValue(args, "--fail-on"));
  if (!dir) { console.error("Missing <export-folder>. See --help."); return 64; }
  const outDir = argValue(args, "--out") ?? ".";
  const name = argValue(args, "--name") ?? "evidence-report";
  const formats = (argValue(args, "--format") ?? "md,html,json").split(",").map((s) => s.trim());
  const configFile = argValue(args, "--config");
  const cfg = mergeConfig(configFile ? JSON.parse(readFileSync(configFile, "utf8")) : undefined);
  const { meta, inputs } = loadExports(dir);
  let report = buildReport(inputs, meta, cfg);
  const previousFile = argValue(args, "--previous");
  if (previousFile) {
    const previous = JSON.parse(readFileSync(previousFile, "utf8")) as Report;
    report.diff = diffReports(previous, report);
  }
  if (args.includes("--anonymise")) {
    report = anonymiseReport(report, collectSensitiveValues(inputs, meta as Record<string, unknown>));
  }
  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  if (formats.includes("md")) { const p = join(outDir, `${name}.md`); writeFileSync(p, renderMarkdown(report)); written.push(p); }
  if (formats.includes("html")) { const p = join(outDir, `${name}.html`); writeFileSync(p, renderHtml(report)); written.push(p); }
  if (formats.includes("json")) { const p = join(outDir, `${name}.json`); writeFileSync(p, JSON.stringify(report, null, 2) + "\n"); written.push(p); }
  console.log(`Verdict: ${report.verdict} (critical ${report.counts.critical}, high ${report.counts.high}, ` +
    `medium ${report.counts.medium}, low ${report.counts.low}, ok ${report.counts.ok}, unknown ${report.counts.unknown})`);
  if (report.diff) {
    console.log(`Diff: ${report.diff.newFindings.length} new, ${report.diff.resolvedFindings.length} resolved, ${report.diff.changedFindings.length} changed, ${report.diff.unverifiedFindings.length} unverified.`);
  }
  for (const p of written) console.log(`Wrote ${p}`);
  const failOn = (argValue(args, "--fail-on") ?? "high") as Severity | "never";
  if (failOn === "never") return 0;
  const worst = Math.max(...report.findings.map((f) => SEVERITY_RANK[f.severity]));
  if (worst >= SEVERITY_RANK[failOn as Severity]) return 2;
  if (report.verdict !== "PASS") return 1;
  return 0;
}

function cmdInit(args: string[]): number {
  const dir = args.find((a) => !a.startsWith("--"));
  if (!dir) { console.error("Missing <folder>. See --help."); return 64; }
  mkdirSync(dir, { recursive: true });
  for (const schema of SCHEMAS) {
    const path = join(dir, `${schema.fileBase}.csv`);
    if (!existsSync(path)) writeFileSync(path, schema.columns.map((c) => c.name).join(";") + "\n");
  }
  const metaPath = join(dir, "meta.json");
  if (!existsSync(metaPath)) {
    writeFileSync(metaPath, JSON.stringify({
      system: "PRD", client: "100", environment: "production",
      collectedAt: new Date().toISOString().slice(0, 10), collectedBy: "",
    }, null, 2) + "\n");
  }
  console.log(`Template exports created in ${dir}. Fill each CSV from its transaction (see README), then run: sap-evidence check ${dir}`);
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
  if (!command || command === "--help" || command === "-h") { console.log(HELP); code = 0; }
  else if (command === "--version" || command === "-v") { console.log(VERSION); code = 0; }
  else if (command === "check") code = cmdCheck(rest);
  else if (command === "init") code = cmdInit(rest);
  else if (command === "schemas") code = cmdSchemas();
  else { console.error(`Unknown command "${command}". See --help.`); code = 64; }
  process.exit(code);
} catch (e) {
  console.error(`Error: ${(e as Error).message}`);
  process.exit(64);
}
