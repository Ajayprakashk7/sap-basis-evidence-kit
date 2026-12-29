---
name: sap-certificate-expiry-watch
description: Watch SAP STRUST certificate expiry offline from an export; flag expired, <=7d critical, <=30d high, <=90d medium certificates with renewal guidance.
---

# Certificate expiry watch (offline, read-only)

## Rules
- Read-only, exports only, use the default privacy-reduced summary and review before authorized sharing, cite STRUST.

## Procedure
1. Collect `certificates.csv` (name, subject, validTo, issuer), one row per certificate across PSEs.
2. Run `node dist/cli.js check ./exports --out ./reports --name evidence-summary`.
3. Report expired and <=30d certificates first: authorized private detail only if locally approved; otherwise summarize severity/count and integration risk (SSO, HTTPS, partners).
4. Renewal guidance: STRUST > replace in PSE, distribute to partners, restart ICM/services if required, then re-export to evidence the new date.
5. Unparseable expiry dates are UNKNOWN — ask for a corrected export, never guess.
