# SAP BASIS Evidence Report — SID-1 client client-001

**Verdict: FAIL** · Reference date: 2026-12-30 · Generated: 2026-12-29T19:04:35.548Z · **Anonymised for external sharing**

| Critical | High | Medium | Low | OK | Unknown |
|---|---|---|---|---|---|
| 2 | 6 | 5 | 0 | 6 | 0 |

## Findings (worst first)

| Severity | Check | Summary | Verify in |
|---|---|---|---|
| 🔴 critical | Background jobs | 3 cancelled job(s), 1 matching business-critical patterns. | SM37 |
| 🔴 critical | Transport imports | Transport DEVK900123 imported with return code 8 (error). | STMS |
| 🟠 high | Certificates | Certificate SSL Server Standard expires in 12 day(s) (2027-01-11). | STRUST |
| 🟠 high | Short dumps | 12 short dump(s); most frequent: TIME_OUT (6). | ST22 |
| 🟠 high | HANA backup age | Last successful Full data backup 30h ago (2026-12-28T18:00:00). | DBACOCKPIT / HANA Studio |
| 🟠 high | Enqueue locks | 2 lock(s); oldest 39h; 1 older than 4h. | SM12 |
| 🟠 high | Update errors | 2 update error(s) — posted documents may be inconsistent. | SM13 |
| 🟠 high | Work process utilisation | DIA work processes 17/20 busy (85%). | SM50 |
| 🟡 medium | HANA alerts | 1 active HANA alert(s), worst severity medium. | DBACOCKPIT / HANA Studio |
| 🟡 medium | Failed mail | 17 failed mail message(s), oldest 1 day(s). | SOST |
| 🟡 medium | tRFC/qRFC errors | 1 queue(s)/destination(s) in error, 42 entr(ies), oldest 3 day(s). | SM58 / SMQ1 / SMQ2 |
| 🟡 medium | Spool usage | Spool numbers 78000/100000 used (78%); oldest request 12 day(s). | SP01 / SP12 |
| 🟡 medium | Transport imports | Transport DEVK900124 imported with return code 4 (warning). | STMS |
| 🟢 ok | Client openness | Client client-001 (role P) changes not allowed. | SCC4 |
| 🟢 ok | HANA backup age | Last successful Log backup 1h ago (2026-12-29T23:30:00). | DBACOCKPIT / HANA Studio |
| 🟢 ok | System change option | Component Global: Not modifiable. | SE06 |
| 🟢 ok | System change option | Component SAP_ABA: Not modifiable. | SE06 |
| 🟢 ok | Work process utilisation | BTC work processes 4/10 busy (40%). | SM50 |
| 🟢 ok | Work process utilisation | UPD work processes 1/4 busy (25%). | SM50 |

## Evidence per check

### 🔴 Background jobs — critical
- **Summary:** 3 cancelled job(s), 1 matching business-critical patterns.
- **Why it matters:** Cancelled jobs silently stop business processes (billing, payroll, interfaces) until someone notices downstream.
- **Verify/fix:** SM37 — SM37 > cancelled job > Job log / spool; fix cause, restart or reschedule, confirm the next run finishes.
- **Evidence:**
  - Business-critical pattern matched: Z_BILLING_RUN
  - Z_BILLING_RUN (20261230 020000, user user-1)
  - Z_INTERFACE_IDOC (20261230 031500, user user-1)
  - Z_REPORT_CLEANUP (20261229 230000, user user-1)

### 🔴 Transport imports — critical
- **Summary:** Transport DEVK900123 imported with return code 8 (error).
- **Why it matters:** RC >= 8 means import steps failed; objects may be missing or inconsistent in the target system.
- **Verify/fix:** STMS — STMS > import history > transport log; fix cause and re-import or forward the corrected request.
- **Evidence:**
  - DEVK900123 RC=8 20261229 Sales pricing fix

### 🟠 Certificates — high
- **Summary:** Certificate SSL Server Standard expires in 12 day(s) (2027-01-11).
- **Why it matters:** Expired certificates break SSO, interfaces and HTTPS integrations without warning at runtime.
- **Verify/fix:** STRUST — STRUST > renew/replace the certificate in its PSE, distribute to partners, restart affected ICM/services if required.
- **Evidence:**
  - SSL Server Standard subject=CN=host-1.example.invalid issuer=Internal CA validTo=2027-01-11

### 🟠 Short dumps — high
- **Summary:** 12 short dump(s); most frequent: TIME_OUT (6).
- **Why it matters:** Repeated dumps indicate defects or resource exhaustion; a single recurring exception is a fixable root cause, not noise.
- **Verify/fix:** ST22 — Open the most frequent exception in ST22, read the error analysis, fix or raise to the application owner; re-export after the fix.
- **Evidence:**
  - TIME_OUT: 6 dump(s)
  - MESSAGE_TYPE_X: 3 dump(s)
  - DBIF_RSQL_SQL_ERROR: 2 dump(s)
  - SYSTEM_NO_TASK_STORAGE: 1 dump(s)
  - Program ZREPORT_SALES: 4
  - Program RBDAPP01: 2
  - Program SAPMV45A: 2

### 🟠 HANA backup age — high
- **Summary:** Last successful Full data backup 30h ago (2026-12-28T18:00:00).
- **Why it matters:** A full/data backup older than the daily cycle means recovery point objectives are already breached.
- **Verify/fix:** DBACOCKPIT / HANA Studio — DBACOCKPIT > Backup > check schedule, destination space and last error; run/verify a backup now if overdue.
- **Evidence:**
  - Full data backup: 2026-12-28T18:00:00 status=Successful

### 🟠 Enqueue locks — high
- **Summary:** 2 lock(s); oldest 39h; 1 older than 4h.
- **Why it matters:** Stale locks block other users and batch jobs; locks surviving overnight usually mean a dead session or forgotten transaction.
- **Verify/fix:** SM12 — SM12 > confirm with lock owner, then delete only confirmed stale locks; check SM50/SM66 for the owning session.
- **Evidence:**
  - user-7 on VBAK — 39h old
  - user-2 on MARA — -8h old

### 🟠 Update errors — high
- **Summary:** 2 update error(s) — posted documents may be inconsistent.
- **Why it matters:** Update terminations mean dialog steps succeeded but database updates did not; financial/logistics data can be inconsistent.
- **Verify/fix:** SM13 — SM13 > select error > analyse; coordinate repeat/delete with functional owner, never delete blindly in production.
- **Evidence:**
  - 30.12.2026 07:02:11 user user-2 tcode VA01
  - 29.12.2026 19:48:52 user user-3 tcode FB01

### 🟠 Work process utilisation — high
- **Summary:** DIA work processes 17/20 busy (85%).
- **Why it matters:** Saturated dialog/update work processes queue users and postings; client-001% DIA means the system feels hung.
- **Verify/fix:** SM50 — SM50/SM66 > identify long-running sessions; check SM21 and ST03N before restarting anything.
- **Evidence:**
  - DIA: 17/20 = 85%

### 🟡 HANA alerts — medium
- **Summary:** 1 active HANA alert(s), worst severity medium.
- **Why it matters:** HANA alerts flag memory, disk, replication and backup risks before they become outages.
- **Verify/fix:** DBACOCKPIT / HANA Studio — DBACOCKPIT > Alerts > follow the alert's recommended action; escalate critical alerts to the DBA immediately.
- **Evidence:**
  - Disk usage data volume [Medium] 78%

### 🟡 Failed mail — medium
- **Summary:** 17 failed mail message(s), oldest 1 day(s).
- **Why it matters:** Failed SOST mail means invoices, alerts and workflow notifications never left the system.
- **Verify/fix:** SOST — SOST > select error > trace; fix SMTP node (SCOT) or recipient, then resend.
- **Evidence:**
  - 20261229 count=17 recipient=user-9

### 🟡 tRFC/qRFC errors — medium
- **Summary:** 1 queue(s)/destination(s) in error, 42 entr(ies), oldest 3 day(s).
- **Why it matters:** Stuck queues silently stop IDocs and integrations; age matters more than count for business impact.
- **Verify/fix:** SM58 / SMQ1 / SMQ2 — SM58/SMQ1/SMQ2 > analyse error, fix destination/partner, then execute/retry queues in order.
- **Evidence:**
  - ZOUT_IDOC_QUEUE Outbound status=SYSFAIL count=42 oldest=20261227

### 🟡 Spool usage — medium
- **Summary:** Spool numbers 78000/100000 used (78%); oldest request 12 day(s).
- **Why it matters:** Exhausted spool numbers stop printing and background job spool output; ancient requests signal a dead printer/queue.
- **Verify/fix:** SP01 / SP12 — SP01/SP12 > run spool reorganisation (RSPO0041) per retention policy; fix stuck output devices in SPAD.
- **Evidence:**
  - used=78000 total=100000 oldestDays=12

### 🟡 Transport imports — medium
- **Summary:** Transport DEVK900124 imported with return code 4 (warning).
- **Why it matters:** RC = 4 warnings are often harmless but must be read once and evidenced, not ignored by habit.
- **Verify/fix:** STMS — STMS > transport log; confirm the warning is expected and record the decision.
- **Evidence:**
  - DEVK900124 RC=4 20261229 Report layout change

### 🟢 Client openness — ok
- **Summary:** Client client-001 (role P) changes not allowed.
- **Why it matters:** An open production client allows direct changes that bypass transport control and audit.
- **Verify/fix:** SCC4 — SCC4 > set production client to no changes/transports allowed; open only under approved change with re-close evidence.
- **Evidence:**
  - client=client-001 role=P changesAllowed=No protection=1

### 🟢 HANA backup age — ok
- **Summary:** Last successful Log backup 1h ago (2026-12-29T23:30:00).
- **Why it matters:** Stale log backups widen the data-loss window and can fill the log volume.
- **Verify/fix:** DBACOCKPIT / HANA Studio — DBACOCKPIT > Backup > check schedule, destination space and last error; run/verify a backup now if overdue.
- **Evidence:**
  - Log backup: 2026-12-29T23:30:00 status=Successful

### 🟢 System change option — ok
- **Summary:** Component Global: Not modifiable.
- **Why it matters:** A modifiable production system permits direct repository changes outside the transport landscape.
- **Verify/fix:** SE06 — SE06 > set system change option to not modifiable in production; evidence any temporary opening in the change record.
- **Evidence:**
  - Global = Not modifiable

### 🟢 System change option — ok
- **Summary:** Component SAP_ABA: Not modifiable.
- **Why it matters:** A modifiable production system permits direct repository changes outside the transport landscape.
- **Verify/fix:** SE06 — SE06 > set system change option to not modifiable in production; evidence any temporary opening in the change record.
- **Evidence:**
  - SAP_ABA = Not modifiable

### 🟢 Work process utilisation — ok
- **Summary:** BTC work processes 4/10 busy (40%).
- **Why it matters:** Saturated dialog/update work processes queue users and postings; client-001% DIA means the system feels hung.
- **Verify/fix:** SM50 — SM50/SM66 > identify long-running sessions; check SM21 and ST03N before restarting anything.
- **Evidence:**
  - BTC: 4/10 = 40%

### 🟢 Work process utilisation — ok
- **Summary:** UPD work processes 1/4 busy (25%).
- **Why it matters:** Saturated dialog/update work processes queue users and postings; client-001% DIA means the system feels hung.
- **Verify/fix:** SM50 — SM50/SM66 > identify long-running sessions; check SM21 and ST03N before restarting anything.
- **Evidence:**
  - UPD: 1/4 = 25%

## Appendix: inputs

| Export | File | Rows | SHA-256 | Warnings/errors |
|---|---|---|---|---|
| dumps | dumps.csv | 12 | a1ce694ad74a… | — |
| jobs | jobs.csv | 4 | a5a218abfa5d… | — |
| updates | updates.csv | 2 | ecfeed91062f… | — |
| locks | locks.csv | 2 | 1f3172e6c208… | — |
| transports | transports.csv | 3 | 23080b9e9c63… | — |
| certificates | certificates.csv | 2 | 8582956a1094… | — |
| hanaAlerts | hana-alerts.csv | 1 | 6694cd624a5e… | — |
| hanaBackup | hana-backup.csv | 2 | 90cbff5e2fea… | — |
| workProcesses | workprocesses.csv | 3 | de8e5c98c7ae… | — |
| spool | spool.csv | 1 | 2dc7e8272b66… | — |
| rfc | rfc.csv | 1 | f2ac3214b926… | — |
| mail | mail.csv | 1 | 7241722de32e… | — |
| clients | clients.csv | 1 | b5bfccebf279… | — |
| systemChange | system-change.csv | 2 | a4292e8535df… | — |

_Generated offline by sap-basis-evidence-kit v1.0.0 from standard exports. A missing export is reported UNKNOWN, never OK. Verify every finding in the named transaction before acting._
