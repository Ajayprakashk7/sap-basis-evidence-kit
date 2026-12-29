---
name: sap-daily-health-check
description: Run an offline SAP BASIS daily health check from standard transaction exports and produce a severity-ranked evidence report. Use when a consultant has ST22/SM37/SM13/SM12/STMS/STRUST/DBACOCKPIT/SM50/SP01/SM58/SOST/SCC4/SE06 exports and no Solution Manager, RFC or GUI access.
---

# SAP BASIS daily health check (offline, read-only)

## Rules
- Read-only. Never connect to an SAP system, never ask for credentials.
- Work only from exports the consultant collected. Missing export = UNKNOWN, never assume OK.
- Use the privacy-reduced default and review before authorized external sharing; never include employer/client identifiers in chat summaries.
- Cite the verifying transaction for every finding. The consultant verifies in-system before acting.

## Procedure
1. Ask for (or locate) the export folder. If templates are needed: `node dist/cli.js init ./exports`, then give the per-transaction export instructions from the README table.
2. Run: `node dist/cli.js check ./exports --out ./reports --name daily-summary --scope-key <private-key> --previous <yesterday>/evidence-report.json` (compare only schema v2, same scope, policy and private key; otherwise take a new baseline).
3. Report: verdict first, then critical/high findings worst-first with transaction + fix, then new/resolved since yesterday, then UNKNOWN checks and exactly which export to collect.
4. Do not invent thresholds or findings beyond the report. If the consultant disputes a severity, verify the evidence and documented policy; never override SAP return-code meanings or hide incomplete evidence.
