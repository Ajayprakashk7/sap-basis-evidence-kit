# Changelog

## 1.0.0 — 2026-12-30

Initial complete release.

- CLI (`check`, `init`, `schemas`) and TypeScript library, zero runtime dependencies, Node ≥ 20.
- 14 offline checks from standard exports: ST22 dumps, SM37 cancelled jobs,
  SM13 update errors, SM12 lock age, STMS transport return codes, STRUST
  certificate expiry, HANA alerts, HANA backup age, SM50 work-process
  utilisation, spool usage, SM58/SMQ1/SMQ2 queue errors, SOST failed mail,
  SCC4 client openness, SE06 system change option.
- Tolerant CSV parser (comma/semicolon/tab, quoted fields, BOM, CRLF) and JSON
  exports; SAP date formats; schema validation with helpful errors.
- Missing or invalid export = UNKNOWN finding, never silently OK.
- Configurable thresholds and business-critical job patterns via JSON config
  (unknown keys rejected).
- Stable anonymiser (SID/host/user/client pseudonyms, e-mail/IP scrubbing).
- Markdown, self-contained HTML and JSON evidence reports with verdict, KPI
  tiles, worst-first findings, per-check evidence and input appendix with SHA-256.
- Diff against a previous report JSON (new/resolved/changed) and CI exit codes.
- Agent Skills pack: daily health check, transport import review, certificate
  expiry watch, HANA backup check.
- Sample anonymised export set with generated example report.
