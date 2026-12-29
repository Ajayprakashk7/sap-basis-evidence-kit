# Security policy

## Scope and threat model

sap-basis-evidence-kit runs fully offline on exports a consultant collected
themselves. It never connects to an SAP system, never asks for credentials,
and makes no network calls. The main risk it manages is **evidence leakage**:
health-check exports contain SIDs, hostnames, usernames and client numbers
that should not leave the customer. Use `--anonymise` before sharing any
report externally, and review the output once — pseudonymisation covers known
identifier fields, e-mails and IPs, but free-text descriptions are your
responsibility.

## Reporting a vulnerability

Please open a private security advisory on GitHub (Security → Report a
vulnerability) rather than a public issue. Include the version, a minimal
reproduction with invented data, and the impact. You should get an initial
response within 7 days.

## Supported versions

The latest 1.x release receives security fixes.
