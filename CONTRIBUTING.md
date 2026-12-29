# Contributing

Thanks for helping BASIS teams evidence their daily checks.

## Ground rules

- **Offline only.** No feature may require RFC, GUI, MCP or network access to an SAP system.
- **No real customer data** in issues, fixtures or examples. Use invented values only; even pseudonymised real evidence must not be posted.
- **Missing evidence is UNKNOWN, never OK.** Every check must preserve this.
- Zero runtime dependencies. Dev dependencies only for build/test.

## Adding a check (the intended contribution path)

1. Add a schema entry in `src/schemas.ts`: file base name, transaction, columns
   (mark required ones), and the exact export hint a consultant follows.
2. Add the check function in `src/checks.ts` and register it in `CHECKS`.
   Return findings with severity, summary, evidence rows, rationale,
   verifying transaction and fix guidance. One finding per subject where the
   subject matters (per certificate, per transport) so diffs stay precise.
3. Add thresholds to `DEFAULT_CONFIG` in `src/types.ts` if the check is tunable.
4. Add boundary tests in `test/checks.test.mjs`: just below, at, and just above
   each threshold; empty export; missing export (UNKNOWN).
5. Use synthetic adversarial cases: malformed/duplicate rows, unknown statuses, zero evidence and privacy markers. Add a sample CSV row set under `examples/sample-exports/` and regenerate the
   example report using a fresh temporary output directory and copy only the reviewed synthetic summary to examples/.
6. Document the check in the README table.

## Development

```bash
npm ci --ignore-scripts
npm test        # builds, then runs the node:test suite
npm run example # creates a fresh summary in ./reports (choose new name for repeat use)
```

## Pull requests

- One check or one fix per PR; include the test evidence in the PR body.
- If you used an AI agent, say so in the PR and confirm you reviewed the diff yourself.
