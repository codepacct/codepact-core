# Codepact CLI

## JSON output

Use `--json` to emit a machine-readable report. Its top-level fields are:

- `version`: the Codepact package version that produced the report.
- `enums`: the contract error enums found by the scan.
- `findings`: the analysis findings.
- `baseline`: baseline status, when a baseline option is used.

## Require at least one enum

Use `codepact --require-enums contracts/` in CI when a successful scan should
cover at least one Rust `#[contracterror]` enum.

If the combined scan finds none, Codepact writes the usual report, lists the
scanned paths on stderr, and exits with status 1. With no paths it scans the
current directory (`.`). Without the flag, an empty scan succeeds.
