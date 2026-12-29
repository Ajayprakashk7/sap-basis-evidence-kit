---
name: sap-transport-import-review
description: Review SAP transport import evidence (STMS return codes) offline from an export, flagging RC>=4 warnings and RC>=8 errors per request. Use after an import window or for audit evidence.
---

# Transport import review (offline, read-only)

## Rules
- Read-only, exports only, use the privacy-reduced default and review before authorized sharing, cite STMS for verification.

## Procedure
1. Collect `transports.csv` (transport, returnCode, importDate, description) from STMS import history.
2. Run `node dist/cli.js check ./exports --out ./reports --name evidence-summary` (other checks will be UNKNOWN if not collected — say so plainly).
3. For each RC >= 8: use request details only in the authorized private local report, state objects may be missing/inconsistent, direct the consultant to STMS > import history > transport log before any re-import.
4. For each RC = 4: ask for the log warning to be read once and the decision recorded; do not dismiss it as harmless without evidence.
5. Summarise clean imports as a count, not a list.
