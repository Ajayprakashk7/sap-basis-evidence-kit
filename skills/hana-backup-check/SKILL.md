---
name: sap-hana-backup-check
description: Evidence HANA backup age offline from a DBACOCKPIT backup-catalog export; flag stale full/data and log backups and missing backup evidence.
---

# HANA backup check (offline, read-only)

## Rules
- Read-only, exports only, use the privacy-reduced default and review before authorized sharing, cite DBACOCKPIT/HANA Studio.
- Missing full or log backup evidence is UNKNOWN, never a pass.

## Procedure
1. Collect `hana-backup.csv` (type, lastSuccessful, status) — last successful full/data and log backups — plus `hana-alerts.csv` if available.
2. Run `node dist/cli.js check ./exports --out ./reports --name evidence-summary`.
3. Report backup ages in hours against thresholds (full >26h high, >48h critical; log >2h high, >8h critical) in approved private detail only; otherwise report severity/count and recovery-point risk.
4. If overdue: direct to DBACOCKPIT > Backup to check schedule, destination space and last error; the consultant runs/verifies the backup, the agent never does.
5. Confirm the next scheduled backup time is known and owned.
