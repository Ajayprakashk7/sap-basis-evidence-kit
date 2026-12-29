# Changelog

## 2.0.0

- Independent review hardening: distinguish SE06 global Repository state from component configuration, mark missing/conflicting global state UNKNOWN, require hour-resolution backup/ref timestamps, distinguish RC6 post-processing and termination, and verify existing private directory ownership, single-link keys and extended ACL absence before writing sensitive bytes. Default redacted report behavior unchanged. Actual synthetic ACL and alias regressions.

- Breaking privacy/report schema: safe pseudonymised summary by default, explicit private detail, optional private keyed comparison, incompatible v1 baselines rejected.
- Strict validated normalized exports; bounded regular-file I/O, UTF-8/UTF-16 decoding, CSV/JSON validation, duplicate rejection, explicit zero-row attestations.
- Unknown or incomplete evidence cannot claim a clean check; preserve valid serious findings, recognize documented RC and production policy, validate dates/statuses/capacity.
- Unassessed prior findings rather than false resolution; escaped output and safe diagnostics; no-overwrite outputs and validated CLI.
- Regression tests, locked build, CI and local packaged installation. No npm registry publication or real SAP certification.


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
