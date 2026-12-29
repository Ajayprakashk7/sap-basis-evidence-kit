# sap-basis-evidence-kit

**Offline SAP BASIS evidence reviews from normalized CSV, TSV and JSON exports.**

Reports 14 checks with conservative findings, explicit UNKNOWN for unsupported or incomplete evidence, a local full-detail report and a default privacy-reduced summary. No connection to SAP, credentials, RFC, GUI scripting, MCP, Solution Manager or Cloud ALM is used. No runtime dependencies.

This is an independent diagnostic utility, not a certified compliance/audit product, monitoring system or authority to perform changes. It cannot establish completeness, authenticity or accuracy of an exported dataset; a qualified BASIS team must verify collection scope, thresholds and findings in the appropriate transaction.

## Installation

Node.js 20+ is targeted. The current version is **2.0.0**; the report schema and privacy defaults intentionally break compatibility with version 1.x. No npm registry publication is assumed. Do not run an unqualified `npx sap-basis-evidence-kit` from a registry.

Build from this reviewed repository revision, in an isolated local directory:

```sh
git clone https://github.com/Ajayprakashk7/sap-basis-evidence-kit.git
cd sap-basis-evidence-kit
npm ci --ignore-scripts
npm test
node dist/cli.js --version
```

The build uses pinned development dependencies from the lockfile; first installation may need network access to the official npm registry. Running the built tool requires only Node, not network access. For local installation after the build: `npm pack --ignore-scripts`, then in a separate tools folder `npm install --offline --ignore-scripts --no-audit --no-fund /absolute/path/to/sap-basis-evidence-kit-2.0.0.tgz`. Invoke the local `node_modules/.bin/sap-evidence` (or the equivalent Windows shim). Check artifact checksums if obtained from a published release; never install an unrelated package with the same name.

## Quick start

```sh
node dist/cli.js init ./exports
# Populate the normalized templates from approved exports; complete meta.json.
node dist/cli.js check ./exports --out ./reports --name daily-summary
# Optional raw private detail: from your organization's approved environment.
# Create a NEW private directory inside a trusted ACL-free workspace; validate local policy first.
mkdir -m 700 ./private-reports
node dist/cli.js check ./exports --out ./private-reports --name daily-private --private
```

Default output is privacy-reduced Markdown, self-contained HTML and JSON. The private mode contains original identifiers, source filenames, evidence text and SHA-256 hashes. Outputs request owner-only POSIX mode bits, are outside the input directory, and never overwrite a prior report. Mode bits alone do not establish confidentiality. Private raw output and scope-key operations additionally require a pre-existing owned, owner-only, ACL-free directory; supported metadata checks are macOS /bin/ls and Linux /usr/bin/getfacl (Linux requires the ACL tools). These checks fail closed if unavailable, and private/key modes are unsupported on other platforms. Default redacted reports remain usable without these private-file features. Use a trusted, stable, approved directory, new base name and appropriate organizational access controls; no external sharing is performed.

Try the invented sample:

```sh
npm run example
# Example report FAIL: critical 3, high 6, medium 5, low 0, OK 5, unknown 0.
```

The bundled [sample report](examples/sample-report.md) is a privacy-reduced example, not a real SAP system.

## Input and evidence contract

Use one normalized file per check, named exactly as below (extensions .csv/.tsv/.txt/.json). Standard ALV list/spreadsheet options vary by transaction, authorization and SAP release; some exports are XLSX rather than text. In such cases use an approved *local* conversion/mapping to the documented normalized columns, never rename an arbitrary workbook to CSV. Use UTF-8 (with or without BOM), or BOM-marked UTF-16LE/BE. Supported separators are comma, semicolon or tab; quoting must be well formed. JSON accepts an array of row objects with unique keys. Header aliases are matched case-insensitively; run `node dist/cli.js schemas` for exact columns and collection hints. Unsupported status codes, ambiguous formats, duplicate files/headers/rows and missing required values are unassessed, not quietly converted to healthy results. Valid serious rows are retained alongside an incomplete finding when safely identifiable.

The loader limits files to 16 MiB each, total export bytes to 64 MiB, entries to 1,024, rows to 20,000 per export and 50,000 total; regular files only, not symlinks, pipes or devices. The output limit is 16 MiB per document. Keep source files stable during reading. Large exports should be collected in a smaller, explicitly documented scope rather than silently truncated.

Required metadata for comparisons:

```json
{
  "system": "INVENTED_SYSTEM",
  "client": "100",
  "scope": "invented-daily-health-same-selection",
  "environment": "production",
  "collectedAt": "2026-12-30T09:00:00+05:30",
  "zeroRowExports": ["jobs"]
}
```

Use an exact collection timestamp, including time zone when known. Offset-free dates/times are interpreted as UTC, not the machine's timezone. HANA backup timestamps must include a time of day; a date-only reference cannot establish hour-scale backup or nonempty lock ages and is reported UNKNOWN. Metadata is optional for a single report, but system and a stable private scope label are mandatory for comparison. `zeroRowExports` is an explicit attestation that a verified collection produced zero rows; use only for a correctly headed empty delimited export (or a valid empty JSON array), not a missing, invalid or unfilled template. HANA backup, capacity/client/configuration checks that require rows remain UNKNOWN without usable data. SE06 requires one explicit Global setting; component modifiability is interpreted in light of the global Repository switch, which does not determine client-specific SCC4 changes. Conflicting or omitted global evidence is unassessed. Optional metadata fields `hostname` and `collectedBy` are private; unknown metadata keys are rejected. Use the same selection criteria, target scope, check policy and collection procedure across reports. The software does not verify the actual SAP selection screen.

| File | Transaction | Normalized evidence |
|---|---|---|
| dumps.csv | ST22 | Date/time, user, program, exception |
| jobs.csv | SM37 | Job name and status (e.g. Cancelled, Finished, Active) |
| updates.csv | SM13 | Date/time, user, status (e.g. Error, Processed) |
| locks.csv | SM12 | Lock timestamp or date + time, user, table |
| transports.csv | STMS | Request, normalized integer RC, optional date/time and target |
| certificates.csv | STRUST | Name, Valid To, optional subject/issuer |
| hana-alerts.csv | DBACOCKPIT | Alert, supported severity (Critical, High, Medium, Low, etc.) |
| hana-backup.csv | DBACOCKPIT | Full/data **and** log last-success timestamps, optional explicit status |
| workprocesses.csv | SM50/SM66 | Work-process type; nonnegative integer busy/total, total >0 |
| spool.csv | SP12/SP01 | Used/total integer capacity and optional oldest days |
| rfc.csv | SM58, SMQ1, SMQ2 | Queue/destination, recognized status (e.g. SYSFAIL, READY), count/oldest date |
| mail.csv | SOST | Recognized status (e.g. Error, Sent), count and date |
| clients.csv | SCC4 | Three-digit client, role and recognized changes setting (Yes, No, No changes allowed, Changes without automatic recording, Automatic recording of changes) |
| system-change.csv | SE06 | Component, recognized setting (Modifiable, Not modifiable, Restricted modifiability) |

Count fields must be unambiguous nonnegative integers up to 1 billion, without decimal or grouping separators. Unsupported localized labels/codes must be normalized by someone who understands the SAP export, not assumed healthy. Unknown values lead to UNKNOWN; the tool does not claim to support all transactions or raw ALV formats/release variants. A non-applicable check still appears UNKNOWN; document the reason in your own approved evidence review instead of manufacturing healthy evidence.

## Thresholds and interpretation

The defaults are local policy examples, not SAP-certified thresholds. A known transport RC0 is clean, RC4/6 is a warning requiring review, recognized RC8/12/13/14/16 are errors, and missing, invalid, non-final or unsupported codes are UNKNOWN. See [SAP transport log return codes](https://help.sap.com/docs/ABAP_PLATFORM_NEW/c238d694b825421f940829321ffa326a/71ba2f1c922146d2b0b41371d1fa632c.html) and [central CTS non-final code explanation](https://help.sap.com/saphelp_scm700_ehp02/helpdata/EN/57/38e26c4eb711d182bf0000e829fbfe/content.htm?no_cache=true). RC policy cannot be overridden.

| Check | Defaults |
|---|---|
| Dumps | ≥1 medium, ≥10 high, ≥50 or ≥20 same exception critical |
| Cancelled jobs | ≥1 medium, ≥5 high, ≥20 or critical job name critical |
| Update errors | ≥1 high, ≥10 critical |
| Locks | ≥4 h medium, ≥24 h high |
| Certificates | ≤90 d medium, ≤30 d high, ≤7 d/expired critical |
| HANA alerts | Worst recognized active severity |
| Backup | Full ≥26 h high / ≥48 h critical; log ≥2 h high / ≥8 h critical; explicitly failed backup at least high |
| Work processes | ≥70%, 80%, 90% medium/high/critical |
| Spool | Highest assessed row ≥70%, 85%, 95% medium/high/critical; oldest ≥30 d medium |
| RFC/mail | RFC ≥1 medium / ≥100 or ≥7 d high; mail ≥1 medium / ≥50 or ≥3 d high |
| Client/system change | Open production client critical; modifiable production system high |

`--config config.json` supports threshold overrides within valid ordering/ranges, literal substring `criticalJobPatterns`, environment and optional `referenceDate`. The default environment is production; if metadata and configuration disagree, production is used conservatively. To assess non-production, both must not indicate production. Never change threshold semantics merely to hide a finding. A FAIL means a critical/high finding; INCOMPLETE means unresolved unknown evidence without a higher known severity; WARN means medium/low only; PASS requires no findings at those severities or UNKNOWN.

## Daily comparison (private key)

The default summary deliberately omits system/client/host/user identifiers, raw paths, input hashes, request names and free-text evidence. For daily comparisons create a dedicated local 32-byte key once, **outside the export and report folders**, and protect it as private evidence. A key is not needed for one-off reports.

```sh
node dist/cli.js init-key /absolute/private/location/scope.key
node dist/cli.js check ./exports --out ./reports --name day-1 --scope-key /absolute/private/location/scope.key
node dist/cli.js check ./exports --out ./reports --name day-2 --scope-key /absolute/private/location/scope.key \
  --previous ./reports/day-1.json
```

The key and its containing directory must be private and ACL-free under the supported checks; keys with multiple hard links are refused. Create that directory securely before invoking init-key, and do not rely on mode bits alone. The same scope key, metadata system/client/scope, effective check policy and report version produce stable HMAC-based opaque fingerprints. Use separate keys for unrelated scopes; never share keys or reuse existing credentials. Back up the key privately. Lost/changed key requires a new baseline; a pseudonymised report without a key cannot be compared. Version 1.x, mismatched privacy modes, scopes and policies are rejected. In private mode, compare only private files with the same identified scope and policy (`--scope-key` is not used). A previous issue becomes **unassessed**, not resolved, when its current evidence is missing/incomplete. A reported resolution means an issue is no longer detected in the comparable supplied evidence, not proof of remediation.

Pseudonymised output still reveals aggregate counts, dates, environment and severity. It is not a guarantee of confidentiality, anonymisation under privacy law, or approval to transmit customer information. Review and obtain appropriate permission before sharing. See [SECURITY.md](SECURITY.md).

## CLI results

- 0: PASS (or explicit `--fail-on never`, which changes exit status only).
- 1: non-PASS below configured severity boundary, including UNKNOWN normally.
- 2: at/above `--fail-on` (default high).
- 64: command, configuration, prior report, output, or input startup error. Do not claim a successful report.

Supported format list: `md,html,json`, with no duplicates or unknown values. Existing outputs are not overwritten. The JSON schema version is 2. For private library use: `loadExports`, `buildReport`, `mergeConfig`; for safe summaries call `anonymiseReport(report, {}, optionalPrivateKeyBuffer)` before generating a comparison. Legacy text-substitution helpers are not privacy-safe and must not be used for sharing.

## Agent Skills, scope and support

The included read-only runbooks require approved normalized exports, local computation, and manual SAP verification. They must never initiate SAP changes, access customer systems or publish raw evidence. SAP, HANA and transaction codes are SAP SE identifiers; this project is not affiliated with or endorsed by SAP. MIT licensed.

Tested locally: macOS arm64, Node 26.8.2/npm 11.19.1; test/build and installed local tarball smoke. Node 20/22/24 CI matrix is prepared; do not infer unobserved CI results or real SAP qualification.
