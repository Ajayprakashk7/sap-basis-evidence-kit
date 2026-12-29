---
name: sap-daily-health-check
description: Run an offline SAP BASIS daily health check from standard transaction exports and produce a severity-ranked evidence report. Use when a consultant has ST22/SM37/SM13/SM12/STMS/STRUST/DBACOCKPIT/SM50/SP01/SM58/SOST/SCC4/SE06 exports and no Solution Manager, RFC or GUI access.
---

# SAP BASIS daily health check (offline, read-only)

## Rules
- Read-only. Never connect to an SAP system, never ask for credentials.
- Work only from exports the consultant collected. Missing export = UNKNOWN, never assume OK.
- Anonymise before sharing outside the customer; never include employer/client identifiers in chat summaries.
- Cite the verifying transaction for every finding. The consultant verifies in-system before acting.

## Procedure
1. Ask for (or locate) the export folder. If templates are needed: `npx sap-basis-evidence-kit init ./exports`, then give the per-transaction export instructions from the README table.
2. Run: `npx sap-basis-evidence-kit check ./exports --anonymise --previous <yesterday>/evidence-report.json` (previous only if it exists).
3. Report: verdict first, then critical/high findings worst-first with transaction + fix, then new/resolved since yesterday, then UNKNOWN checks and exactly which export to collect.
4. Do not invent thresholds or findings beyond the report. If the consultant disputes a severity, offer a config override (`--config`) rather than editing the report.
