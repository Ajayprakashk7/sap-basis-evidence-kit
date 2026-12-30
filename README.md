# sap-basis-evidence-kit

![sap-basis-evidence-kit](assets/readme-banner.png)

[![CI](https://github.com/Ajayprakashk7/sap-basis-evidence-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/Ajayprakashk7/sap-basis-evidence-kit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Offline SAP BASIS health-check evidence reports from standard exports.**
No RFC, no GUI scripting, no MCP server, no Solution Manager / Cloud ALM access required.

## The problem

BASIS teams without Solution Manager or Cloud ALM do daily health checks by opening
~20 transactions per system — ST22, SM37, SM13, SM12, STMS, STRUST, DBACOCKPIT,
SM50, SP01, SM58/SMQ1/SMQ2, SOST, SCC4, SE06 — and pasting screenshots into
Word/Excel for audits, handover and management reporting.

Existing open-source SAP tooling mostly assumes live access: an MCP server, RFC
credentials, or SAP GUI automation. Many consultants cannot get any of those —
customer security policy, jump hosts, segregated networks, no SolMan licence.
What they *can* always do is export a list: ALV → spreadsheet/CSV is available
in every transaction, on every release, with display-only authorisations.

This kit turns a folder of those exports into a **severity-ranked evidence
report** (Markdown + self-contained HTML + JSON) in seconds:

- 14 checks with explicit thresholds, rationale, and the exact transaction to verify/fix each finding
- **A missing export is reported `UNKNOWN`, never silently OK** — absent evidence is a finding
- **Anonymiser** for sharing outside the customer: SIDs, hostnames, usernames and
  client numbers become stable pseudonyms (`SID-1`, `host-1`, `user-1`, `client-001`),
  so day-to-day diffs still line up
- **Diff against yesterday's report**: new / resolved / severity-changed findings
- Exit codes for scheduled runs and CI
- Zero runtime dependencies, Node ≥ 20, MIT

## Quick start (<60 seconds)

Not yet published to npm (no `npx sap-basis-evidence-kit` yet) — clone and
run (Node ≥ 20, zero runtime dependencies). Try the included sample
(anonymised, deliberately unhealthy):

```bash
git clone https://github.com/Ajayprakashk7/sap-basis-evidence-kit.git
cd sap-basis-evidence-kit
npm install && npm run build
npm run example
```

Sample output (excerpt of the generated
[examples/sample-report.md](examples/sample-report.md)):

```text
Verdict: FAIL · Critical 2 · High 6 · Medium 5 · Low 0 · OK 6 · Unknown 0
🔴 critical  Background jobs     3 cancelled job(s), 1 business-critical  (SM37)
🔴 critical  Transport imports   DEVK900123 imported with return code 8   (STMS)
🟠 high      Certificates        SSL Server Standard expires in 12 days  (STRUST)
```

Your own exports (from the clone; `sap-evidence` is the future npm binary name):

```bash
node dist/cli.js init ./exports        # template CSVs + meta.json
# fill the CSVs from the transactions below (or paste values)
node dist/cli.js check ./exports --anonymise
# -> evidence-report.md / .html / .json ; exit 2 if critical/high present
```

## Collecting the exports

One file per check in a single folder, CSV (comma/semicolon/tab, quoted fields
all handled) or JSON (array of row objects). Column names are matched
case-insensitively with aliases; run `node dist/cli.js schemas` for the exact
schema, or see the table below. SAP date formats `DD.MM.YYYY`, `YYYYMMDD`,
`YYYY-MM-DD` and times `HH:MM:SS`/`HHMMSS` are all accepted.

General ALV export path: display the list → **List → Export → Spreadsheet**
(or the ALV export button) → save as the file name below. For classic lists:
**System → List → Save → Local File → spreadsheet**.

| File | Transaction | What to export |
|---|---|---|
| `dumps.csv` | ST22 | Short dumps for the period (date, user, program, exception) |
| `jobs.csv` | SM37 | Cancelled jobs (add Finished for context) |
| `updates.csv` | SM13 | Update records in error status |
| `locks.csv` | SM12 | All enqueue locks with date/time (age is computed) |
| `transports.csv` | STMS | Import history **with return codes** |
| `certificates.csv` | STRUST | One row per certificate with Valid To date |
| `hana-alerts.csv` | DBACOCKPIT | Active HANA alerts with severity |
| `hana-backup.csv` | DBACOCKPIT | Last successful full/data and log backup timestamps |
| `workprocesses.csv` | SM50/SM66 | Per type (DIA/BTC/UPD…): total and busy |
| `spool.csv` | SP12/SP01 | Used vs total spool numbers, oldest request age |
| `rfc.csv` | SM58, SMQ1, SMQ2 | Queues/destinations in error, count, oldest entry |
| `mail.csv` | SOST | Failed outbound mail |
| `clients.csv` | SCC4 | Client, role, changes allowed?, protection level |
| `system-change.csv` | SE06 | Global/component modifiability |
| `meta.json` | — | `{system, client, environment, collectedAt, collectedBy, hostname}` |

You do not need all files: missing ones are reported `UNKNOWN` and the verdict
becomes `INCOMPLETE` (unless something worse is found), so a partial collection
is still useful and honestly labelled.

## What it checks (defaults, all configurable)

| Check | Example thresholds |
|---|---|
| Short dumps (ST22) | ≥1 medium, ≥10 high, ≥50 or ≥20 of one exception critical |
| Cancelled jobs (SM37) | ≥1 medium, ≥5 high; business-critical name patterns (PAYROLL, BILLING…) critical |
| Update errors (SM13) | ≥1 high, ≥10 critical |
| Old locks (SM12) | >4 h medium, >24 h high |
| Transport RC (STMS) | RC ≥4 medium (per request), RC ≥8 critical |
| Certificates (STRUST) | ≤90 d medium, ≤30 d high, ≤7 d or expired critical |
| HANA alerts | worst active severity wins |
| Backup age | full >26 h high / >48 h critical; log >2 h high / >8 h critical; no full row = UNKNOWN |
| Work processes (SM50) | ≥70% medium, ≥80% high, ≥90% critical per type |
| Spool (SP12) | ≥70/85/95% medium/high/critical; oldest request >30 d medium |
| tRFC/qRFC (SM58/SMQ) | ≥1 medium; ≥100 entries or oldest >7 d high |
| Failed mail (SOST) | ≥1 medium; ≥50 or oldest >3 d high |
| Client openness (SCC4) | production client open for changes = critical |
| System change (SE06) | modifiable production system = high |

## Configuration

`--config config.json` — partial overrides, unknown keys and wrong types are
rejected with the exact path so a typo never silently disables a check:

```json
{
  "environment": "production",
  "criticalJobPatterns": ["PAYROLL", "Z_BILLING", "INTERFACE"],
  "thresholds": { "certificates": { "highDays": 45 }, "dumps": { "high": 5 } }
}
```

## Daily use: diff + exit codes

```bash
node dist/cli.js check ./exports --previous  # `sap-evidence` once published ./yesterday/evidence-report.json --anonymise
echo $?   # 0 pass · 1 medium/low/unknown · 2 at/above --fail-on (default high)
```

The report gains a "Changes since previous report" section (new / resolved /
changed), which is the part auditors and handover actually read.

## Library use

```ts
import { loadExports, buildReport, mergeConfig, renderMarkdown } from "sap-basis-evidence-kit";
const { meta, inputs } = loadExports("./exports");
const report = buildReport(inputs, meta, mergeConfig());
console.log(report.verdict, renderMarkdown(report));
```

## Agent Skills

`skills/` contains read-only runbooks for AI agents (daily health check,
transport import review, certificate expiry watch, HANA backup check). They
instruct the agent to work only from exports the consultant collected, to
anonymise before sharing, and to cite the verifying transaction for every
finding. No system access, no credentials, no client data.

## What this is not

- Not a monitoring system: it evidences a point in time from exports you collect.
- Not a replacement for Solution Manager/Cloud ALM where those exist.
- It never connects to an SAP system and never asks for credentials.
- Thresholds are sensible defaults, not SAP recommendations — tune them per landscape.

## Contributing

A new check is a small module plus a fixture — see [CONTRIBUTING.md](CONTRIBUTING.md).
Start with a [good first issue](https://github.com/Ajayprakashk7/sap-basis-evidence-kit/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).

## Licence

MIT. SAP, HANA and transaction codes are trademarks/identifiers of SAP SE;
this is an independent open-source project, not affiliated with or endorsed by SAP.
